"""The ad blocker, if the user links one: an AdGuard Home that already runs somewhere. The office only reads its numbers."""
import base64
import json
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from . import settings

LOCK = threading.Lock()
_seen = {"at": 0, "data": None}


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None  # the sign-in goes to the linked address and nowhere else


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), Stay)


def ask(to, what):
    sign = base64.b64encode(f"{to['user']}:{to['password']}".encode()).decode()
    with OPENER.open(urllib.request.Request(f"{to['url']}/control/{what}", headers={"Authorization": "Basic " + sign}), timeout=6) as r:
        return json.loads(r.read(16 << 20))


def numbers(to):
    """What the panel shows. Raises ValueError with words for the user."""
    try:
        status, s = ask(to, "status"), ask(to, "stats")
        total, off = int(s["num_dns_queries"]), sum(int(s.get(k) or 0) for k in ("num_blocked_filtering", "num_replaced_safebrowsing", "num_replaced_parental"))
        return {"on": bool(status["protection_enabled"] and status["running"]), "total": total, "blocked": off,
                "span": f"{len(s.get('dns_queries') or []) or 24} {'days' if s.get('time_units') == 'days' else 'hours'}",
                "top": [[str(name), int(n)] for row in (s.get("top_blocked_domains") or [])[:10] for name, n in row.items()]}
    except urllib.error.HTTPError as e:
        raise ValueError({401: "The name or password is not right.", 403: "The name or password is not right.",
                          429: "AdGuard Home had too many wrong sign-ins. Wait 15 minutes and try again."}.get(e.code, "Something answers there, but it is not AdGuard Home."))
    except OSError:
        raise ValueError("AdGuard Home does not answer. Is its computer on, and is the address right?")
    except (ValueError, KeyError, TypeError, AttributeError):
        raise ValueError("Something answers there, but it is not AdGuard Home.")


def link(body):
    """Keeps the address and sign-in, but only once they work."""
    url = str(body.get("url") or "").strip()
    parts = urlsplit(url if "://" in url else "http://" + url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or not parts.netloc.isascii():
        raise ValueError("That is not a web address. It looks like http://192.168.1.5")
    to = {"url": f"{parts.scheme}://{parts.netloc}", "user": str(body.get("user") or "")[:200], "password": str(body.get("password") or "")[:200]}
    data = numbers(to)
    with LOCK:
        keep(to)
        _seen.update(at=time.time(), data=data)


def unlink():
    with LOCK:
        keep(None)
        _seen.update(at=0, data=None)


def keep(to):
    with settings.LOCK:
        settings.save({**settings.get(), "shield": to})


def look():
    """The numbers, at most half a minute old, or {"error"}."""
    with LOCK:
        to = settings.get().get("shield")
        if not to:
            return {"error": "No ad blocker is linked."}
        # AdGuard Home shuts out an address that keeps signing in wrongly, so after an error it is left alone for longer
        if time.time() - _seen["at"] > (300 if "error" in (_seen["data"] or {}) else 30):
            try:
                data = numbers(to)
            except ValueError as e:
                data = {"error": str(e)}
            _seen.update(at=time.time(), data=data)
        return _seen["data"]
