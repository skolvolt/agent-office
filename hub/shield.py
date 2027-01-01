"""Shield, the ad blocker's page, for who links an AdGuard Home that already runs somewhere. Only the office's own computer
gets the page: it shows what was blocked for whom, and changes what is blocked. Other screens get two totals."""
import base64
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime
from urllib.parse import urlsplit

from . import links, settings

DAY = 86400
FILE = settings.DATA / "shield.json"  # {"allowed": {host: until or null}, "kept": {host: when}}
LOCK = threading.RLock()
NAME = re.compile(r"(?=.{1,253}$)[a-z0-9_][a-z0-9_-]{0,62}(\.[a-z0-9_][a-z0-9_-]{0,62})+")
# Lists that are about danger, by their name. shortcut: a dangerous site that only an ad list blocks counts as an ad; add more words or a threat list of its own when that matters
DANGER = re.compile(r"threat|malware|malicious|phish|scam|fraud|badware|fake|ransom|urlhaus|security", re.I)
FEATURE = re.compile(r"(^|[.-])(login|auth|accounts?|signin|sso|oauth|pay|payments?|checkout|updates?|downloads?|cdn|static|assets|img|images|media|video|stream|push|mail|captcha|verify|maps|support)\d*(?=[.-])")
ADS = re.compile(r"(^|[.-])(ads?|adservice|adserver|metrics?|track|tracker|tracking|pixel|beacon|stats|events|logs?|crash|measurement)\d*(?=[.-])|analytics|telemetry|adservi|adsystem|doubleclick|syndication")
TWO = {"com.au", "net.au", "org.au", "co.uk", "org.uk", "co.nz", "co.jp", "com.br", "co.in", "co.za", "com.sg", "com.cn"}
WHO = {end: (name, what) for name, what, ends in (
    ("Google", "Ads, analytics and crash reports.", "doubleclick.net googlesyndication.com google-analytics.com app-measurement.com googletagmanager.com googleadservices.com crashlytics.com"),
    ("Meta", "Ads and measurement for Facebook and Instagram.", "facebook.net facebook.com fbcdn.net instagram.com atdmt.com"),
    ("Microsoft", "Usage reports from Windows and Office.", "events.data.microsoft.com appcenter.ms clarity.ms"),
    ("Apple", "Ad measurement and usage reports.", "iadsdk.apple.com xp.apple.com metrics.icloud.com"),
    ("Apple Private Relay", "Would let Safari skip the ad blocker.", "mask.icloud.com mask-h2.icloud.com"),
    ("Other DNS services", "Would let apps skip the ad blocker.", "cloudflare-dns.com dns.google"),
    ("Amazon", "Ads and usage reports.", "amazon-adsystem.com"),
    ("Mozilla", "Firefox usage reports and sponsored content.", "telemetry.mozilla.org"),
    ("Sentry", "Crash and error reports sent by apps.", "sentry.io"),
    ("AppsFlyer", "Tracks which ads led you to install or use apps.", "appsflyer.com appsflyersdk.com"),
    ("Branch", "Tracks which links you open. Some 'open in app' links need it.", "branch.io"),
    ("Comscore", "Audience measurement.", "scorecardresearch.com")) for end in ends.split()}
UPDATES = ("gdmf.apple.com", "update.microsoft.com", "windowsupdate.com", "update.googleapis.com", "security.ubuntu.com")
SIGN_IN = "The name or password is not right."
BUSY = "AdGuard Home had too many wrong sign-ins. Wait 15 minutes and try again."
_hold = {"until": 0, "why": ""}
_cache = {}
_told = {}  # {(host, level): when it last waited}, for the sound


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None  # the sign-in goes to the linked address and nowhere else


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), Stay)


def ask(what, body=None, to=None, wait=10):
    """One question to AdGuard Home. Raises ValueError with words for the user."""
    linked = to is None
    to = to or settings.get().get("shield")
    if not to:
        raise ValueError("No ad blocker is linked.")
    if linked and time.time() < _hold["until"]:
        raise ValueError(_hold["why"])
    sign = base64.b64encode(f"{to['user']}:{to['password']}".encode()).decode()
    request = urllib.request.Request(f"{to['url']}/control/{what}", None if body is None else json.dumps(body).encode(), {"Authorization": "Basic " + sign, "Content-Type": "application/json"})
    try:
        with OPENER.open(request, timeout=wait) as r:
            text = r.read(256 << 20).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 429):
            why = BUSY if e.code == 429 else SIGN_IN
            if linked:  # it shuts out an address that keeps signing in wrongly, so leave it alone for a while
                _hold.update(until=time.time() + 300, why=why + " Link it again in Settings.")
            raise ValueError(why)
        raise ValueError("AdGuard Home refused that." if linked else "Something answers there, but it is not AdGuard Home.")
    except OSError:
        raise ValueError("AdGuard Home does not answer. Is its computer on, and is the address right?")
    try:
        return json.loads(text)
    except ValueError:
        return text  # changes are answered with a bare OK


def cached(key, most, make):
    """One caller works it out, the others wait for that answer."""
    with LOCK:
        c = _cache.setdefault(key, {"at": None, "value": None, "lock": threading.Lock()})
    with c["lock"]:
        if c["at"] is None or time.monotonic() - c["at"] > most:
            c["value"], c["at"] = make(), time.monotonic()
        return c["value"]


# ---- the link ----
def link(body):
    """Keeps the address and sign-in, but only once they work."""
    url = str(body.get("url") or "").strip()
    parts = urlsplit(url if "://" in url else "http://" + url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or not parts.netloc.isascii():
        raise ValueError("That is not a web address. It looks like http://192.168.1.5")
    to = {"url": f"{parts.scheme}://{parts.netloc}", "user": str(body.get("user") or "")[:200], "password": str(body.get("password") or "")[:200]}
    status, numbers = ask("status", to=to), ask("stats", to=to)
    if not isinstance(status, dict) or "protection_enabled" not in status or not isinstance(numbers, dict) or "num_dns_queries" not in numbers:
        raise ValueError("Something answers there, but it is not AdGuard Home.")
    unlink()
    _hold["until"] = 0
    keep_link(to)


def unlink():
    if settings.get().get("shield"):
        try:
            change(remove=[h for h, until in load()["allowed"].items() if until])  # nobody would end these later
        except ValueError:
            pass  # it is gone or has another password: the link must still come off
    keep_link(None)
    FILE.unlink(missing_ok=True)
    with LOCK:
        _cache.clear()


def keep_link(to):
    with settings.LOCK:
        settings.save({**settings.get(), "shield": to})


def totals():
    """What other screens may see."""
    def make():
        s, status = ask("stats"), ask("status")
        return {"on": bool(status["protection_enabled"] and status["running"]), "total": int(s["num_dns_queries"]),
                "blocked": sum(int(s.get(k) or 0) for k in ("num_blocked_filtering", "num_replaced_safebrowsing", "num_replaced_parental")), "span": span(s)}
    try:
        return cached("totals", 30, make)
    except (ValueError, KeyError, TypeError) as e:
        return {"error": str(e) if isinstance(e, ValueError) else "AdGuard Home gave an odd answer."}


def span(s):
    return f"{len(s.get('dns_queries') or []) or 24} {'days' if s.get('time_units') == 'days' else 'hours'}"


# ---- allowing and keeping ----
def load():
    with LOCK:
        kept = json.loads(FILE.read_text(encoding="utf-8")) if FILE.exists() else {}
        return {"allowed": kept.get("allowed", {}), "kept": kept.get("kept", {})}


def save(now):
    settings.write(FILE, json.dumps(now))


def rule(host):
    return f"@@||{host}^$important"


def change(add=None, until=None, remove=()):
    """Only ever adds or removes rules this page made; the user's own rules stay as they are."""
    with LOCK:
        now = load()
        gone = {rule(h) for h in remove if h in now["allowed"]}
        if not add and not gone:
            return
        before = ask("filtering/status").get("user_rules") or []
        if add and rule(add) in before and add not in now["allowed"]:
            return  # the user made this very rule in AdGuard Home
        rules = [r for r in before if r not in gone]
        now["allowed"] = {h: t for h, t in now["allowed"].items() if h not in remove}
        if add:
            now["allowed"][add] = until
            save(now)  # first, so that a rule can never be there without this page knowing it made it
            if rule(add) not in rules:
                rules.append(rule(add))
        ask("filtering/set_rules", {"rules": rules})
        save(now)


def blocked(host):
    x = cached("log", 10, read_log).get(host)
    if not x:
        raise ValueError("That address has not been blocked recently.")
    return x


def act(what, body):
    """One of the page's buttons."""
    if what == "pause":
        minutes = body.get("minutes")
        if minutes not in (0, 5, 15):
            raise ValueError("Choose 5 or 15 minutes.")
        ask("protection", {"enabled": minutes == 0, "duration": minutes * 60000})
    else:
        host = str(body.get("host")).lower()
        if not NAME.fullmatch(host):
            raise ValueError("That is not the name of a site.")
        if what == "undo":
            change(remove=[host])
        elif what == "allow":
            minutes = body.get("minutes")
            if minutes not in (0, 15, 60):
                raise ValueError("Choose 15 minutes, 1 hour or always.")
            if blocked(host)["level"] == "danger" and minutes != 15:
                raise ValueError("Dangerous sites can only be allowed for 15 minutes.")
            change(add=host, until=time.time() + minutes * 60 if minutes else None)
        else:
            if what == "keep":
                blocked(host)
            with LOCK:
                now = load()
                now["kept"].pop(host, None)
                if what == "keep":
                    now["kept"][host] = int(time.time())
                save(now)
    with LOCK:
        for key in ("health", "totals"):
            _cache.pop(key, None)
    return {"ok": True}


def end_allowed(all_timed=False):
    """Blocks again what was allowed for a while."""
    if settings.get().get("shield"):
        change(remove=[h for h, until in load()["allowed"].items() if until and (all_timed or until < time.time())])


def watch():
    turn = 0
    while True:
        for work in (end_allowed, alert) if turn % 3 == 0 else (end_allowed,):
            try:
                work()
            except Exception:
                pass  # it is tried again in a moment, until it works
        turn += 1
        time.sleep(10)


# ---- the sound for a new threat or review ----
def alert():
    if settings.get().get("shield"):
        level = news(sites(), time.time())
        if level:
            play(level)


def news(found, now):
    """The level to sound for, a threat before a review, or None. A site sounds once, until it has been gone for an hour."""
    waiting = {(x["host"], x["level"]) for x in found if x["level"] != "routine" and not x.get("kept")}
    new = {level for host, level in waiting if (host, level) not in _told}
    _told.update(dict.fromkeys(waiting, now))
    for key in [k for k, at in _told.items() if now - at > 3600]:
        del _told[key]
    return "danger" if "danger" in new else "review" if new else None


def play(level):
    """A sound that comes with the computer; silent where there is none."""
    threat = level == "danger"
    if os.name == "nt":
        import winsound
        name = "Windows Critical Stop" if threat else "Windows Notify System Generic"
        return winsound.PlaySound(os.path.join(os.environ["SystemRoot"], "Media", name + ".wav"), winsound.SND_FILENAME)
    if sys.platform == "darwin":
        player, file = "afplay", f"/System/Library/Sounds/{'Basso' if threat else 'Glass'}.aiff"
    else:
        player, file = shutil.which("pw-play") or shutil.which("paplay"), f"/usr/share/sounds/freedesktop/stereo/{'dialog-warning' if threat else 'message'}.oga"
    if player and os.path.isfile(file):
        subprocess.run([player, file], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)


# ---- what was blocked ----
def moment(text):
    try:
        return datetime.fromisoformat(re.sub(r"(\.\d{6})\d+", r"\1", str(text).replace("Z", "+00:00"))).timestamp()
    except ValueError:
        pass
    try:  # Python before 3.11 wants 3 or 6 digits after the point
        return datetime.fromisoformat(re.sub(r"\.\d+", "", str(text).replace("Z", "+00:00"))).timestamp()
    except ValueError:
        return 0


def who(host):
    p = host.split(".")
    for i in range(len(p) - 1):
        if ".".join(p[i:]) in WHO:
            return WHO[".".join(p[i:])]
    return ".".join(p[-3 if ".".join(p[-2:]) in TWO else -2:]), None


def names():
    """Names for addresses, as far as the office or Tailscale knows them."""
    def make():
        net = links.status()
        return {**{x["address"]: x["name"] for x in [net.get("me") or {}, *(net.get("others") or [])] if x.get("address")}, **{p["address"]: p["name"] for p in settings.get()["pcs"]}}
    return cached("names", 60, make)


def read_log():
    """Every block of the last 24 hours, grouped by address."""
    lists = {f["id"]: f["name"] for f in ask("filtering/status").get("filters") or []}
    known, found, now = names(), {}, time.time()
    for e in ask("querylog?limit=50000&response_status=blocked", wait=60).get("data") or []:
        at = moment(e["time"])
        if now - at > DAY:
            continue
        host = e["question"]["name"].lower().rstrip(".")
        x = found.setdefault(host, {"host": host, "count": 0, "burst": 0, "last": at, "devices": [], "danger": False})
        x["count"] += 1
        x["last"] = max(x["last"], at)
        x["burst"] += now - at < 600
        device = known.get(e.get("client")) or (e.get("client_info") or {}).get("name") or e.get("client") or "Unknown"
        if device not in x["devices"]:
            x["devices"].append(device)
        on = [lists.get(r.get("filter_list_id"), "") for r in e.get("rules") or []]
        x["danger"] = x["danger"] or e.get("reason") == "FilteredSafeBrowsing" or any(DANGER.search(n) for n in on)
    for host, x in found.items():
        x["who"], what = who(host)
        if x.pop("danger"):
            x.update(level="danger", why="On a malware, phishing or scam list. Keep it blocked unless you are certain.")
        elif what:
            x.update(level="routine", why=what)
        elif ADS.search(host):
            x.update(level="routine", why="Ads or tracking.")
        elif FEATURE.search(host):
            x.update(level="review", why="The name suggests a real feature, such as sign-in, media or downloads.")
        elif x["burst"] >= 8:
            x.update(level="review", why=f"Tried {x['burst']} times in 10 minutes. An app may be stuck.")
        else:
            x.update(level="routine", why="On an ad or tracking list.")
    return found


def sites():
    """What was blocked and is not allowed now, with what was kept blocked marked."""
    log, kept = cached("log", 10, read_log), load()
    out = []
    for x in log.values():
        if x["host"] in kept["allowed"]:
            continue
        mine = x["host"] in kept["kept"] and x["level"] != "routine"
        out.append({**x, "level": "danger" if x["level"] == "danger" else "routine", "kept": True} if mine else x)
    return out


def items():
    """Everything the page shows."""
    out, log, kept = sites(), cached("log", 10, read_log), load()
    threats = sum(x["count"] for x in log.values() if x["level"] == "danger")
    return {"items": sorted(out, key=lambda x: -x["last"]), "allowed": [{"host": h, "who": who(h)[0], "until": t} for h, t in kept["allowed"].items()],
            "stats": {"threats": threats, "other": sum(x["count"] for x in log.values()) - threats}, "health": cached("health", 30, health), "url": settings.get()["shield"]["url"]}


# ---- is it working ----
def lookup(host, server, port):
    """A real DNS question to the blocker, asked the way a phone asks it."""
    mark = os.urandom(2)
    ask_for = mark + struct.pack(">5H", 0x100, 1, 0, 0, 0) + b"".join(bytes([len(x)]) + x.encode() for x in host.split(".")) + b"\0\0\1\0\1"
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(5)
        s.connect((server, port))
        s.send(ask_for)
        said = s.recv(4096)
    return said[:2] == mark and said[3] & 15 == 0 and struct.unpack(">H", said[6:8])[0] > 0


def health():
    now, checks, paused = time.time(), [], None

    def check(title, test):
        try:
            state, detail = test()
        except Exception:
            state, detail = "warn", "This test did not finish."
        checks.append({"state": state, "title": title, "detail": detail})
    status, filters = ask("status"), ask("filtering/status")
    on = status["protection_enabled"] and filters.get("enabled", True)
    filtered = lambda host: ask("filtering/check_host?name=" + host)["reason"].startswith("Filtered")
    if on:
        check("Blocking", lambda: ("ok", "A known ad address is blocked.") if filtered("doubleclick.net") else ("bad", "A known ad address got through."))
    else:
        left = (status.get("protection_disabled_duration") or 0) / 1000
        paused = now + left if left else None
        check("Blocking", lambda: ("warn", "Paused. It turns back on by itself.") if left else ("bad", "Turned off. Choose Resume to turn it back on."))
    server = urlsplit(settings.get()["shield"]["url"]).hostname
    check("Internet lookups", lambda: ("ok", "Normal sites are being found.") if lookup("example.com", server, int(status.get("dns_port") or 53)) else ("bad", "Normal sites are not being found."))

    def lists():
        used = [f for f in filters.get("filters") or [] if f["enabled"]]
        empty, late = [f["name"] for f in used if not f["rules_count"]], [f["name"] for f in used if now - moment(f.get("last_updated")) > 8 * DAY]
        if empty or not used:
            return "bad", "Empty: " + ", ".join(empty) if empty else "No lists are turned on."
        return ("warn", "Not updated for over a week: " + ", ".join(late)) if late else ("ok", f"{len(used)} lists with {sum(f['rules_count'] for f in used):,} rules.")
    check("Blocklists", lists)

    def updates():
        stopped = [h for h in UPDATES if filtered(h)]
        return ("warn", "Blocked: " + ", ".join(stopped)) if stopped else ("ok", "Apple, Windows, Google and Ubuntu updates are allowed.")
    check("System updates", lambda: cached("updates", 600, updates))
    devices, over = [], "24 hours"
    try:
        s, known = ask("stats"), names()
        over = span(s)
        devices = [{"name": known.get(a) or a, "queries": n} for row in s.get("top_clients") or [] for a, n in row.items()]
    except (ValueError, TypeError, AttributeError):
        pass
    states = {c["state"] for c in checks}
    return {"state": "bad" if "bad" in states else "paused" if paused else "warn" if "warn" in states else "ok", "paused_until": paused, "checks": checks, "devices": devices, "span": over}
