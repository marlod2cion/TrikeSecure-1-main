"""Selenium checks and the corresponding Excel test case descriptions."""
from dataclasses import dataclass

from selenium.webdriver.common.keys import Keys

from browser import (Step, absent, aria, attribute, button, click, contains, css, enabled, fill,
                     focused, no_request, path_is, press, refresh, request, see, see_text, text_is, tour, xpath)
from fixtures import ACCOUNTS, PASSWORD


@dataclass(frozen=True)
class Case:
    id: str
    area: str
    title: str
    steps: tuple[Step, ...]
    actor: str = ""
    route: str = "/"
    scenario: str = ""
    live: bool = False

    @property
    def preconditions(self):
        if self.live:
            role = "LGU admin" if self.actor == "admin" else self.actor
            session = f"Sign in with the private {role} demo credentials." if role else "Start signed out."
            return f"{session} Open {self.route} on the deployed TrikeSecure website."
        session = f"Start signed in as {ACCOUNTS[self.actor]['fullName']}." if self.actor else "Start signed out."
        scenario = f" Use scenario {self.scenario}." if self.scenario else ""
        return f"{session} Open {self.route} in the local synthetic environment.{scenario}"

    @property
    def instructions(self):
        actions = [step.description for step in self.steps if not step.check]
        return "\n".join(f"{index}. {action}" for index, action in enumerate(actions, 1)) or "Open the page from the setup."

    @property
    def expected(self):
        return "\n".join(step.description for step in self.steps if step.check)


CASES = []
AREAS = {
    "AUTH": "Sign-in and session",
    "REG": "Registration",
    "RIDE": "Ride booking",
    "SAFE": "Vehicle verification and safety",
    "ACCT": "Commuter account and support",
    "DRV": "Driver and TODA",
    "LGU": "LGU administration",
}


def case(identifier, title, *steps, actor="", route="/", scenario=""):
    CASES.append(Case(identifier, AREAS[identifier.split("-")[0]], title, steps, actor, route, scenario))


def tap(label, scope="//button"):
    return click(button(label, scope), f"“{label}”")


def admin(identifier, title, *steps, tab=None, actor="admin", scenario=""):
    navigation = (tap(tab, "//nav//button"),) if tab else ()
    case(identifier, title, *navigation, *steps, actor=actor, route="/admin", scenario=scenario)


def commuter(identifier, title, *steps, tab=None, panel=None, scenario=""):
    navigation = (click(tour(f"nav-{tab}"), f"{tab.title()} tab"),) if tab else ()
    if panel:
        navigation += (tap(panel),)
    case(identifier, title, *navigation, *steps, actor="commuter", scenario=scenario)


EMAIL = css("#login-email")
PASS = css("#login-pass")
CONFIRM = css("#login-confirm-pass")
NAME = css("#login-fullname")
SUBMIT = css(".login-root form button[type=submit]")
ADMIN_EMAIL = css("#admin-email")
ADMIN_PASS = css("#admin-pass")
COMMUTER_EMAIL = ACCOUNTS["commuter"]["email"]
TO_LOGIN = tap("Already have an account? Sign in")
TO_REGISTER = tap("Don't have an account? Register")
SIGN_IN = click(SUBMIT, "sign-in submit")
REGISTER = click(SUBMIT, "registration submit")
LANGUAGE = css(".lang-toggle")
PORTAL = text_is("Admin Portal", "//h2")


def login(email=COMMUTER_EMAIL, password=PASSWORD, *, admin_portal=False, submit=True):
    email_field, password_field = (ADMIN_EMAIL, ADMIN_PASS) if admin_portal else (EMAIL, PASS)
    steps = (fill(email_field, email, "email"), fill(password_field, password, "password", secret=True))
    return (*steps, SIGN_IN) if submit else steps


case("AUTH-01", "Open the public TrikeSecure gateway", see(css('img[alt="TrikeSecure"]'), "TrikeSecure logo"),
     see_text("Safe. Secure. Tricycle."), see(EMAIL, "email field"))
case("AUTH-02", "Keep sign-in disabled when both fields are empty", enabled(SUBMIT, "Sign in", False))
case("AUTH-03", "Keep sign-in disabled when password is missing", fill(EMAIL, COMMUTER_EMAIL, "email"),
     enabled(SUBMIT, "Sign in", False))
case("AUTH-04", "Keep sign-in disabled when email is missing", fill(PASS, PASSWORD, "password", secret=True),
     enabled(SUBMIT, "Sign in", False))
case("AUTH-05", "Reject an email without a domain suffix", *login("commuter@local"),
     see_text("Please enter a valid email address."))
case("AUTH-06", "Display an invalid-credentials response", *login(password="Wrong-Synthetic!52"),
     see_text("Invalid credentials."), enabled(SUBMIT, "Sign in"))
case("AUTH-07", "Clear credential error when the email changes", *login(password="Wrong-Synthetic!52"),
     see_text("Invalid credentials."), fill(EMAIL, "other@example.invalid", "email"),
     absent(text_is("Invalid credentials."), "invalid-credentials error"))
case("AUTH-08", "Reveal a masked sign-in password", fill(PASS, PASSWORD, "password", secret=True),
     click(aria("Show password"), "Show password"), attribute(PASS, "type", "text", "password field"))
case("AUTH-09", "Mask the password again", click(aria("Show password"), "Show password"),
     click(aria("Hide password"), "Hide password"), attribute(PASS, "type", "password", "password field"))
case("AUTH-10", "Sign in as a commuter using Enter", *login(submit=False),
     press(PASS, Keys.ENTER, "password field"), see_text("Where to?"))
case("AUTH-11", "Normalize uppercase and spaced email before sign-in", *login("  COMMUTER@EXAMPLE.INVALID  "),
     request("POST", "/auth/login", email=COMMUTER_EMAIL), see_text("Where to?"))
case("AUTH-12", "Open the driver dashboard after valid sign-in", *login(ACCOUNTS["driver"]["email"]),
     see_text("Duty Status"))
case("AUTH-13", "Restore an authenticated commuter after refresh", see_text("Where to?"), refresh(),
     see_text("Where to?"), actor="commuter")
case("AUTH-14", "Clear the commuter session after logout", click(tour("nav-account"), "Account tab"),
     tap("Logout"), see(EMAIL, "sign-in email field"), refresh(), see(EMAIL, "sign-in email field"), actor="commuter")
case("AUTH-15", "Open the admin portal while signed out", see(PORTAL, "Admin Portal heading"),
     enabled(SUBMIT, "Secure Login", False), route="/admin")
case("AUTH-16", "Show the portal denial for a commuter login", *login(admin_portal=True),
     see_text("Unauthorized. Only administrators can access this portal."), route="/admin")
case("AUTH-17", "Switch the gateway to Filipino", click(LANGUAGE, "language switcher"),
     see_text("Ligtas. Ligal. Tricycle."))
case("AUTH-18", "Persist Filipino language after refresh", click(LANGUAGE, "language switcher"),
     see_text("Ligtas. Ligal. Tricycle."), refresh(), attribute(LANGUAGE, "data-lang", "tl", "language switcher"))

REG_EMAIL = "new-commuter@example.invalid"
STRENGTH_ERROR = "Use 8+ chars with uppercase, number, and symbol."
REG_SUCCESS = "Account created successfully. Please sign in."


def registration(name="QA New Commuter", email=REG_EMAIL, password=PASSWORD, confirm=None):
    fields = [(NAME, name, "full name"), (EMAIL, email, "email"),
              (PASS, password, "password"), (CONFIRM, password if confirm is None else confirm, "confirm password")]
    return tuple(fill(locator, value, label, secret=locator in (PASS, CONFIRM))
                 for locator, value, label in fields if value)


case("REG-01", "Open registration from the gateway", TO_REGISTER, see_text("Create a new account"),
     see(NAME, "full-name field"), see(CONFIRM, "confirm-password field"))
case("REG-02", "Return from registration to sign-in", TO_REGISTER, TO_LOGIN,
     see_text("Safe. Secure. Tricycle."), absent(css(".login-expandable.is-open"), "expanded registration fields"))
case("REG-03", "Disable registration without a full name", TO_REGISTER, *registration(name=""),
     enabled(SUBMIT, "Register", False))
case("REG-04", "Disable registration without an email", TO_REGISTER, *registration(email=""),
     enabled(SUBMIT, "Register", False))
case("REG-05", "Disable registration without a password", TO_REGISTER, *registration(password="", confirm=PASSWORD),
     enabled(SUBMIT, "Register", False))
case("REG-06", "Disable registration without password confirmation", TO_REGISTER, *registration(confirm=""),
     enabled(SUBMIT, "Register", False))
case("REG-07", "Reject registration with an invalid email", TO_REGISTER, *registration(email="new@local"),
     REGISTER, see_text("Please enter a valid email address."))
for identifier, rule, weak in [
    ("REG-08", "fewer than eight characters", "Qa!123"),
    ("REG-09", "no uppercase letter", "synthetic!42"),
    ("REG-10", "no number", "Synthetic-Only!"),
    ("REG-11", "no symbol", "SyntheticOnly42"),
]:
    case(identifier, f"Reject a password with {rule}", TO_REGISTER, *registration(password=weak),
         REGISTER, see_text(STRENGTH_ERROR))
case("REG-12", "Reject mismatched registration passwords", TO_REGISTER,
     *registration(confirm="Different-Synthetic!42"), REGISTER, see_text("Passwords do not match."))
case("REG-13", "Submit and confirm a new commuter registration", TO_REGISTER, *registration(), REGISTER,
     request("POST", "/auth/register", role="commuter", email=REG_EMAIL), see_text(REG_SUCCESS))
case("REG-14", "Submit and confirm a new trike-rider registration", TO_REGISTER, tap("Trike Rider"),
     *registration(email="new-driver@example.invalid"), REGISTER,
     request("POST", "/auth/register", role="driver", email="new-driver@example.invalid"), see_text(REG_SUCCESS))
case("REG-15", "Handle a duplicate registration email", TO_REGISTER, *registration(email=COMMUTER_EMAIL), REGISTER,
     see_text("This email is already registered. Try signing in instead."))
case("REG-16", "Trim registration name and normalize email", TO_REGISTER,
     *registration(name="  QA New Commuter  ", email=" NEW-COMMUTER@EXAMPLE.INVALID "), REGISTER,
     request("POST", "/auth/register", fullName="QA New Commuter", email=REG_EMAIL, username="newcommuter"),
     see_text(REG_SUCCESS))

PICKUP, DESTINATION, BOOK = tour("pickup-field"), tour("destination-field"), tour("book-button")
DIALOG = css("dialog[open]")
SEARCH = css('dialog[open] [role="combobox"]')
PREVIEW = css('section[aria-label="Trip preview"]')
FARE_QUOTE = css('[data-testid="fare-quote"]')
MARKET, PLAZA = "Nasugbu Public Market", "Plaza de Roxas"
OPEN_PICKUP = click(PICKUP, "pickup field")
OPEN_DESTINATION = click(DESTINATION, "destination field")
BOOK_RIDE = click(BOOK, "Book a Tricycle")


def landmark(name):
    return click(xpath(f'//dialog[@open]//button[.//span[normalize-space(.)="{name}"]]'), f"landmark “{name}”")


TRIP = (OPEN_PICKUP, landmark(PLAZA), OPEN_DESTINATION, landmark(MARKET))
PLAZA_SEARCH = fill(SEARCH, "Plaza de Roxas", "location search")

commuter("RIDE-01", "Keep booking disabled with no endpoints", enabled(BOOK, "Book a Tricycle", False))
commuter("RIDE-02", "Open pickup search with keyboard focus", OPEN_PICKUP, see_text("Set your pickup location"),
         focused(SEARCH, "location search"))
commuter("RIDE-03", "Open destination search with popular landmarks", OPEN_DESTINATION, see_text("Going to"),
         see_text("Popular places in Nasugbu"))
commuter("RIDE-04", "Dismiss the search modal with Escape", OPEN_PICKUP, see(DIALOG, "pickup dialog"),
         press(SEARCH, Keys.ESCAPE, "location search"), absent(DIALOG, "pickup dialog"))
commuter("RIDE-05", "Close location search with its Back button", OPEN_DESTINATION,
         click(aria("Back to booking"), "Back to booking"), absent(DIALOG, "destination dialog"))
commuter("RIDE-06", "Show no-results guidance for an unknown location", OPEN_PICKUP,
         fill(SEARCH, "qzxvqq", "location search"), see_text("No places found. Try a landmark or choose on the map."))
commuter("RIDE-07", "Clear a typed query and restore popular landmarks", OPEN_PICKUP, PLAZA_SEARCH,
         click(aria("Clear location search"), "Clear location search"), attribute(SEARCH, "value", "", "location search"),
         see_text("Popular places in Nasugbu"))
commuter("RIDE-08", "Select a search result with arrow key and Enter", OPEN_PICKUP, PLAZA_SEARCH,
         attribute(SEARCH, "aria-expanded", "true", "location search"), press(SEARCH, Keys.ARROW_DOWN, "location search"),
         press(SEARCH, Keys.ENTER, "location search"), contains(PICKUP, PLAZA, "pickup field"))
commuter("RIDE-09", "Show search outage and retry actions", OPEN_DESTINATION,
         fill(SEARCH, "Offline landmark", "location search"),
         see_text("Online search is temporarily unavailable. You can choose a local landmark or use the map."),
         enabled(button("Retry search"), "Retry search"), enabled(button("Choose on map"), "Choose on map"))
commuter("RIDE-10", "Keep booking disabled after selecting only pickup", OPEN_PICKUP, landmark(PLAZA),
         contains(PICKUP, PLAZA, "pickup field"), enabled(BOOK, "Book a Tricycle", False))
commuter("RIDE-11", "Clear destination after selecting a complete trip", *TRIP,
         click(aria("Clear destination"), "Clear destination"), enabled(BOOK, "Book a Tricycle", False),
         absent(PREVIEW, "trip preview"))
commuter("RIDE-12", "Explain denied GPS and retain the pickup field", tap("Use my location"),
         see_text("Location access is off. Allow this site to use your location in your browser and check your device settings, or choose a pickup on the map."),
         enabled(PICKUP, "pickup field"))
commuter("RIDE-13", "Show 4.2 km of road distance and a 12-minute ETA", *TRIP,
         contains(PREVIEW, "Road distance · 4.2 km", "trip preview"),
         contains(PREVIEW, "Estimated time · 12 min", "trip preview"))
commuter("RIDE-14", "Show straight-line distance when road directions fail", *TRIP,
         contains(PREVIEW, "Straight-line distance", "trip preview"),
         see_text("Road directions and ETA are unavailable."), scenario="route-unavailable")
commuter("RIDE-15", "Display the quoted fare and enable booking", *TRIP,
         contains(FARE_QUOTE, "₱35.00", "fare quote"), enabled(BOOK, "Book a Tricycle"))
commuter("RIDE-16", "Block booking when fare settings are unavailable", *TRIP,
         see_text("Fare settings are unavailable. Ask an administrator to check the active fare rates."),
         enabled(button("Refresh fare quote"), "Refresh fare quote"), enabled(BOOK, "Book a Tricycle", False),
         scenario="quote-unavailable")
commuter("RIDE-17", "Request a quoted ride and cancel the search", *TRIP, enabled(BOOK, "Book a Tricycle"), BOOK_RIDE,
         see_text("Searching for a driver"), request("POST", "/rides/request", quoteToken="qa-quote"),
         tap("Cancel Ride"), request("POST", "/rides/77/cancel"), absent(text_is("Searching for a driver"), "ride search overlay"))
commuter("RIDE-18", "Surface booking failure and enable another attempt", *TRIP, BOOK_RIDE,
         see_text("Synthetic booking is temporarily unavailable."), enabled(BOOK, "Book a Tricycle"),
         scenario="booking-unavailable")

SCAN_SEARCH = css('[data-tour="manual-search"] input')
REPORT = button("Submit Report")


def scan_query(value):
    return (fill(SCAN_SEARCH, value, "vehicle search"), press(SCAN_SEARCH, Keys.ENTER, "vehicle search"))


commuter("SAFE-01", "Open vehicle verification and find the QR photo option", see_text("Verify the Tricycle"),
         see_text("Scan QR photo"), tab="scan")
commuter("SAFE-02", "Show verified details when searching by driver name", *scan_query("QA Driver"),
         see_text("Verified Driver"), see_text("QA Driver"), tab="scan")
commuter("SAFE-03", "Show the body number when searching by body number", *scan_query("QA-0142"),
         see_text("Verified Driver"), see_text("QA-0142"), tab="scan")
commuter("SAFE-04", "Show the plate and LGU reference when searching by plate", *scan_query("QAT-0142"),
         see(text_is("QAT-0142", '//p[normalize-space(.)="Plate Number"]/following-sibling::p'), "matching plate"),
         see_text("QA-LGU-142"), tab="scan")
commuter("SAFE-05", "Show no-match feedback for an unknown vehicle", *scan_query("unknown vehicle"),
         see_text("No matching drivers or vehicles found."), tab="scan")
commuter("SAFE-06", "Show a recoverable vehicle lookup outage", *scan_query("Offline vehicle"),
         see_text("Unable to search for drivers and vehicles. Please try again."), tab="scan")
commuter("SAFE-07", "Choose the unverified vehicle from separate search matches", *scan_query("QA fleet"),
         click(xpath('//button[@aria-pressed and contains(., "QAT-0143")]'), "vehicle QAT-0143"),
         see_text("Driver and vehicle"), see_text("QAT-0143"), tab="scan")
commuter("SAFE-08", "Dismiss an active-ride SOS countdown with Escape",
         click(aria("Emergency SOS"), "Emergency SOS"), focused(button("Cancel SOS"), "Cancel SOS"),
         press(button("Cancel SOS"), Keys.ESCAPE, "Cancel SOS"),
         absent(css("dialog.v-sos-overlay"), "SOS countdown"), no_request("POST", "/sos"), scenario="active-ride")
commuter("SAFE-09", "Select an incident category without a verified vehicle", tap("Select an issue..."), tap("Overcharging"),
         see(button("Overcharging"), "selected Overcharging category"), enabled(REPORT, "Submit Report", False), tab="report")
commuter("SAFE-10", "Submit an incident report from a verified vehicle", *scan_query("QAT-0142"),
         tap("File a Report"), see_text("Report Center"), tap("Select an issue..."), tap("Reckless Driver"),
         fill(css('[placeholder="Describe the full incident here..."]'), "Synthetic incident details.", "incident details"),
         tap("Submit Report"), request("POST", "/complaints", tricycleId=22, driverId=102, complaintType="reckless"),
         see_text("Complaint submitted successfully."), tab="scan")

SUBJECT = xpath('//label[normalize-space(.)="Subject"]/input')
MESSAGE = xpath('//label[normalize-space(.)="Message"]/textarea')
SEND = button("Send request")


def support_fields(subject="QA Booking Help", message="Synthetic support request."):
    return fill(SUBJECT, subject, "Subject"), fill(MESSAGE, message, "Message")


commuter("ACCT-01", "Identify the signed-in commuter on the account page", see_text("My Account"),
         see_text("QA Commuter"), tab="account")
commuter("ACCT-02", "Display the commuter's stored email on the profile", see_text("Profile Information"),
         attribute(css('[placeholder="Email address"]'), "value", COMMUTER_EMAIL, "profile email"), tab="account", panel="Profile")
commuter("ACCT-03", "Open edit mode and enable the full-name field", click(css('button[title="Edit Profile"]'), "Edit Profile"),
         enabled(css('[placeholder="Full name"]'), "full-name field"), see(button("Save Changes"), "Save Changes"), tab="account", panel="Profile")
commuter("ACCT-04", "Return from profile to the account page", tap("Back"), see_text("My Account"),
         tab="account", panel="Profile")
commuter("ACCT-05", "Reject mismatched profile password updates",
         fill(css('input[autocomplete="current-password"]'), PASSWORD, "current password", secret=True),
         fill(css("#profile-new-password"), "Synthetic-New!87", "new password", secret=True),
         fill(css("#profile-confirm-password"), "Synthetic-Other!87", "confirm password", secret=True),
         tap("Update Password"), see_text("Passwords do not match."), tab="account", panel="Profile")
for identifier, label, empty in [
    ("ACCT-06", "Rides", "No rides yet"),
    ("ACCT-07", "Reports", "No reports filed"),
    ("ACCT-08", "SOS", "No SOS alerts sent"),
]:
    commuter(identifier, f"Show the empty {label} history", tap(label), see_text(empty), tab="account", panel="History")
SHARE_LOCATION = xpath('//p[normalize-space(.)="Share live location during rides"]/../following-sibling::button[@aria-pressed]')
commuter("ACCT-09", "Persist the live-location privacy preference after refresh",
         attribute(SHARE_LOCATION, "aria-pressed", "true", "live-location privacy switch"),
         click(SHARE_LOCATION, "live-location privacy switch"),
         attribute(SHARE_LOCATION, "aria-pressed", "false", "live-location privacy switch"),
         refresh(), click(tour("nav-account"), "Account tab"), tap("Privacy & Security"),
         attribute(SHARE_LOCATION, "aria-pressed", "false", "live-location privacy switch"),
         tab="account", panel="Privacy & Security")
commuter("ACCT-10", "List the empty support request history", see_text("You have no support requests yet."),
         tab="account", panel="Support")
commuter("ACCT-11", "Require a support message before sending", fill(SUBJECT, "QA Booking Help", "Subject"),
         enabled(SEND, "Send request", False), tab="account", panel="Support")
commuter("ACCT-12", "Submit a support case and show its reference", *support_fields(), tap("Send request"),
         contains(css('[data-testid="support-receipt"]'), "TS-A0123456789B", "support receipt"),
         request("POST", "/support/contact", subject="QA Booking Help"), tab="account", panel="Support")
commuter("ACCT-13", "Load the submitted case in recent support requests", *support_fields("QA Map Question"), tap("Send request"),
         see(text_is("QA Map Question", "//li//p"), "new support case in recent history"),
         see_text("TS-A0123456789B · Open"), tab="account", panel="Support")
commuter("ACCT-14", "Retain support text after a synthetic API failure", *support_fields(), tap("Send request"),
         see_text("Could not save your request. Check your connection and try again."),
         attribute(SUBJECT, "value", "QA Booking Help", "support subject"), enabled(SEND, "Send request"),
         tab="account", panel="Support", scenario="support-unavailable")

DUTY = css('[data-tour="driver-duty-toggle"] input')
DRIVER_ACCOUNT = click(tour("driver-nav-account"), "driver Account tab")
DRIVER_QR = click(tour("driver-nav-qr"), "driver QR card tab")

case("DRV-01", "Show approved driver duty controls", see_text("Duty Status"), see(tour("driver-online-card"), "duty status card"), actor="driver")
case("DRV-02", "Take the driver off duty with the keyboard", see_text("You\'re online now"),
     press(DUTY, Keys.SPACE, "duty switch"), see_text("Offline"), actor="driver")
case("DRV-03", "Return online after going off duty", press(DUTY, Keys.SPACE, "duty switch"),
     see_text("Offline"), press(DUTY, Keys.SPACE, "duty switch"), see_text("You\'re online now"), actor="driver")
case("DRV-04", "Render the driver QR identification card", DRIVER_QR, see_text("Your ID Card"),
     see_text("QA-0142"), actor="driver")
case("DRV-05", "Display driver earnings on the account page", DRIVER_ACCOUNT, see_text("QA Driver"),
     see_text("₱59.00"), actor="driver")
case("DRV-06", "Show the empty completed-trip history", DRIVER_ACCOUNT, tap("Trip History"),
     see_text("No completed trips yet."), actor="driver")
case("DRV-07", "Show LGU support on the driver account", DRIVER_ACCOUNT, tap("Contact Support"),
     see_text("Contact LGU support"), actor="driver")
case("DRV-08", "Hide president navigation from an ordinary driver", see_text("Duty Status"),
     absent(tour("driver-nav-president"), "president navigation"), actor="driver")
case("DRV-09", "Open TODA membership reviews as a president", click(tour("driver-nav-president"), "president navigation"),
     see_text("TODA Membership Requests"), see_text("No membership requests in this filter right now."), actor="president")
case("DRV-10", "Show setup requirements for a driver awaiting approval", see_text("Complete your driver account"),
     absent(tour("driver-duty-toggle"), "duty controls"), actor="pending")

admin("LGU-01", "Sign in through the LGU portal", *login(ACCOUNTS["admin"]["email"], admin_portal=True),
      see_text("LGU Review Center"), see_text("QA LGU Administrator"), actor="")
case("LGU-02", "Redirect a gateway admin sign-in to the LGU portal", *login(ACCOUNTS["admin"]["email"]),
     path_is("/admin"), see_text("LGU Review Center"))
admin("LGU-03", "Use overview quick actions to open franchise reviews", tap("Franchises", "//main//button"),
      see_text("Franchise Applications"))
admin("LGU-04", "Approve a synthetic pending TODA application", see_text("Pending TODA Applications"),
      see_text("QA Central TODA"), tap("Approve"), request("PATCH", "/admin/todas/42/review", status="approved"),
      see_text("TODA approved."), absent(text_is("Pending TODA Applications", "//h2"), "pending TODA section"),
      tab="Drivers & Tricycles", scenario="pending-toda")
admin("LGU-05", "Show an empty driver review list", see_text("No drivers match your filters."), tab="Drivers & Tricycles")
admin("LGU-06", "Show an empty franchise review list", see_text("No franchise records for this filter."), tab="Franchises")
admin("LGU-07", "Show the empty live ride monitor", see_text("No active rides right now"), tab="Live Rides")
admin("LGU-08", "Show an empty SOS alert queue", see_text("No SOS alerts match your filters."), tab="SOS Alerts")
admin("LGU-09", "Show an empty complaints queue", see_text("No complaints match your filters."), tab="Complaints")
admin("LGU-10", "Show active fare settings and empty history", see_text("Base Fare (PHP)"), see_text("No fare history yet."), tab="Fare Settings")
admin("LGU-11", "Show the support case queue and map providers", see_text("Support case queue"),
      see_text("Geoapify location search"), see_text("OSRM road routing"), tab="Support Operations")
admin("LGU-12", "Show an empty driver ratings queue", see_text("No ratings match your filters."), tab="Ride Ratings")
admin("LGU-13", "Persist dark mode after refreshing the admin dashboard", tap("Dark Mode"),
      see(css("body.dark-mode"), "dark-mode body"), refresh(), see_text("LGU Review Center"),
      see(css("body.dark-mode"), "dark-mode body"))
admin("LGU-14", "Log out of the admin portal and keep it signed out", tap("Secure Logout"), see(PORTAL, "Admin Portal heading"),
      refresh(), see(PORTAL, "Admin Portal heading"))

if len(CASES) != 100 or len({test.id for test in CASES}) != len(CASES):
    raise ValueError("The Selenium catalog must contain 100 unique case IDs.")

