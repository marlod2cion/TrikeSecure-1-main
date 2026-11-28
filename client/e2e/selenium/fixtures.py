"""Serve the built app with deterministic, in-memory API responses."""
import json
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from functools import partial
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import parse_qs, urlsplit

PASSWORD = "Synthetic-Only!42"
ACCOUNTS = {
    key: {"userId": number, "role": role, "email": f"{key}@example.invalid",
          "fullName": name, "username": key}
    for key, number, role, name in [
        ("commuter", 101, "commuter", "QA Commuter"),
        ("driver", 102, "driver", "QA Driver"),
        ("president", 103, "driver", "QA President"),
        ("pending", 104, "driver", "QA Pending Driver"),
        ("admin", 105, "admin", "QA LGU Administrator"),
    ]
}
VEHICLE = {
    "tricycleId": 22, "bodyNumber": "QA-0142", "plateNumber": "QAT-0142",
    "makeModel": "QA Tricycle", "color": "Blue", "todaName": "QA Central TODA",
    "lguReferenceNo": "QA-LGU-142", "tricycleStatus": "approved", "verified": True,
    "driver": {"id": 102, "fullName": "QA Driver", "membershipRole": "member"},
}
FARE = {"base_fare": 20, "base_distance_km": 2, "per_km_rate": 5}

EMPTY_RESPONSES = {
    "/driver/todas": [],
    "/driver/reference/nasugbu-barangays": {"barangays": []},
    "/driver/membership-requests": {"requests": []},
    "/fuel/prices": {"prices": []},
    "/rides/nearby": {"rides": []},
    "/rides/driver-active": {"rides": []},
    "/rides/history": {"rides": []},
    "/rides/driver-history": {"rides": []},
    "/complaints/history": {"complaints": []},
    "/sos/history": {"alerts": []},
    "/admin/drivers": [],
    "/admin/franchises": [],
    "/admin/complaints": [],
    "/admin/sos-alerts": [],
    "/admin/ratings": [],
    "/admin/map-services": {"since": "2026-01-01T00:00:00Z", "providers": [
        {"provider": name, "counts": {"success": 0}, "last": None} for name in ("geoapify", "osrm")
    ]},
    "/admin/rides/live": [],
    "/fare/history": [],
    "/geocode/reverse": {"features": []},
}


class Fixtures:
    def __init__(self, scenario=""):
        self.scenario = scenario
        self.writes = []
        self.support_cases = []
        self.pending_todas = ([{"todaId": 42, "todaName": "QA Central TODA", "status": "pending",
                                "presidentFullName": "QA President", "barangay": "Bucana", "municipality": "Nasugbu"}]
                              if scenario == "pending-toda" else [])
        self.ride = {"requestId": 77, "status": "accepted", "driverName": "QA Driver",
                     "pickupLocation": "QA Plaza", "dropoffLocation": "QA Market"} if scenario == "active-ride" else None

    def response(self, method, path, query, data, actor):
        if method != "GET":
            self.writes.append((method, path, data))
        if method == "GET" and path in EMPTY_RESPONSES:
            return 200, EMPTY_RESPONSES[path], {}

        if (method, path) == ("GET", "/auth/me"):
            return (200, ACCOUNTS[actor], {}) if actor else (401, {"message": "Sign in required."}, {})
        if (method, path) == ("POST", "/auth/login"):
            key = next((key for key, user in ACCOUNTS.items() if user["email"] == data.get("email")), None)
            if key and data.get("password") == PASSWORD:
                return 200, {"message": "Login successful.", **ACCOUNTS[key]}, {"Set-Cookie": f"qa_actor={key}; Path=/; HttpOnly"}
            return 401, {"message": "Invalid credentials."}, {}
        if (method, path) == ("POST", "/auth/register"):
            if any(user["email"] == data.get("email") for user in ACCOUNTS.values()):
                return 409, {"message": "Email already registered."}, {}
            return 201, {"message": "User registered successfully."}, {}
        if (method, path) == ("POST", "/auth/logout"):
            return 200, {"message": "Logged out."}, {"Set-Cookie": "qa_actor=; Path=/; Max-Age=0"}

        if path == "/geocode/search":
            if query.get("text", [""])[0].casefold() == "offline landmark":
                return 503, {"code": "GEOCODING_UNAVAILABLE"}, {}
            return 200, {"features": []}, {}
        if path == "/route":
            if self.scenario == "route-unavailable":
                return 503, {"message": "Synthetic route outage."}, {}
            coords = [[float(query[key][0]) for key in pair]
                      for pair in (("startLat", "startLng"), ("endLat", "endLng"))]
            return 200, {"coords": coords, "routeType": "road", "distanceMeters": 4200, "durationSeconds": 720}, {}
        if path == "/fare/latest":
            return 200, FARE, {}
        if path == "/rides/quote":
            if self.scenario == "quote-unavailable":
                return 503, {"code": "FARE_SETTINGS_UNAVAILABLE"}, {}
            expiry = datetime.now(timezone.utc) + timedelta(minutes=5)
            return 200, {"fareAmount": 35, "quoteToken": "qa-quote", "expiresAt": expiry.isoformat()}, {}
        if (method, path) == ("GET", "/rides/active"):
            return 200, {"ride": self.ride}, {}
        if (method, path) == ("POST", "/rides/request"):
            if self.scenario == "booking-unavailable":
                return 503, {"message": "Synthetic booking is temporarily unavailable."}, {}
            self.ride = {"requestId": 77, "status": "waiting"}
            return 201, {"ride": self.ride}, {}
        if (method, path) == ("GET", "/rides/77/status"):
            return 200, {"ride": self.ride}, {}
        if (method, path) == ("POST", "/rides/77/cancel"):
            self.ride = None
            return 200, {"status": "cancelled"}, {}
        if path == "/scan/search":
            value = query.get("q", [""])[0].casefold()
            if value == "offline vehicle":
                return 503, {"message": "Unable to search for drivers and vehicles. Please try again."}, {}
            if value in {"qa driver", "qa-0142", "qat-0142"}:
                return 200, {"vehicles": [VEHICLE]}, {}
            if value == "qa fleet":
                pending = {**VEHICLE, "tricycleId": 23, "bodyNumber": "QA-0143", "plateNumber": "QAT-0143",
                           "verified": False, "tricycleStatus": "pending"}
                return 200, {"vehicles": [VEHICLE, pending]}, {}
            return 200, {"vehicles": []}, {}
        if (method, path) == ("POST", "/complaints"):
            return 200, {"message": "Complaint submitted successfully.", "complaintId": 88}, {}
        if path == "/rides/driver-profile":
            return 200, {
                "driverId": ACCOUNTS[actor]["userId"], "fullName": ACCOUNTS[actor]["fullName"],
                "canOperate": actor != "pending", "onboardingStep": "membership" if actor == "pending" else "completed",
                "presidentToolsEnabled": actor == "president", "qrCodeValue": "qa-vehicle-code",
                "bodyNumber": VEHICLE["bodyNumber"], "plateNumber": VEHICLE["plateNumber"],
                "todaName": VEHICLE["todaName"], "membershipStatus": "approved",
                "todayEarnings": 59, "todayTrips": 2,
            }, {}
        if path == "/profile/me":
            return 200, {"user": {**ACCOUNTS[actor], "mobileNumber": "09171234567"}}, {}
        if (method, path) == ("POST", "/support/contact"):
            if self.scenario == "support-unavailable":
                return 503, {"message": "Synthetic support outage."}, {}
            item = {"reference": "TS-A0123456789B", "subject": data["subject"],
                    "status": "open", "createdAt": datetime.now(timezone.utc).isoformat()}
            self.support_cases.append(item)
            return 201, {"case": item}, {}
        if (method, path) == ("GET", "/admin/todas"):
            return 200, self.pending_todas, {}
        if (method, path) == ("PATCH", "/admin/todas/42/review") and self.pending_todas:
            toda = self.pending_todas.pop()
            toda["status"] = data["status"]
            return 200, {"toda": toda, "message": f"TODA {toda['status']}."}, {}
        if path in {"/support/cases", "/admin/support/cases"}:
            return 200, {"cases": self.support_cases}, {}

        return 404, {"message": f"No synthetic response for {method} {path}."}, {}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/__qa_blank":
            return self.send_bytes(b"<!doctype html><title>TrikeSecure QA reset</title>", "text/html")
        if path.startswith("/api/"):
            return self.api_response()
        if path in {"/", "/admin"}:
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self):
        self.api_response()

    def do_PUT(self):
        self.api_response()

    def do_PATCH(self):
        self.api_response()

    def api_response(self):
        url = urlsplit(self.path)
        cookies = SimpleCookie(self.headers.get("Cookie"))
        actor = cookies["qa_actor"].value if "qa_actor" in cookies else None
        length = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(length)) if length else {}
        status, result, headers = self.server.fixtures.response(
            self.command, url.path.removeprefix("/api"), parse_qs(url.query), data, actor,
        )
        self.send_bytes(json.dumps(result).encode("utf-8"), "application/json", status, headers)

    def send_bytes(self, body, content_type, status=200, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass


@contextmanager
def serve(build):
    if not (build / "index.html").is_file():
        raise FileNotFoundError(f"Frontend build missing at {build}. Build with VITE_API_URL=/api.")
    handler = partial(Handler, directory=str(build))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        server.fixtures = Fixtures()
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()

