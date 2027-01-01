"""The one settings file, data/office.json. Everything the setup pages send is checked here."""
import json
import os
import re
import secrets
import threading
from pathlib import Path
from urllib.parse import urlsplit

DATA = Path(os.environ.get("AGENT_OFFICE_DATA") or Path(__file__).resolve().parent.parent / "data")
FILE = DATA / "office.json"
LOCK = threading.RLock()
MOST_PCS = 6
VIEWERS = ("none", "tailscale", "wifi")
_now = None


def new_key():
    return secrets.token_urlsafe(16)


def first():
    return {"company": "My Company", "done": False, "claude": (Path.home() / ".claude").is_dir(), "viewers": "none",
            "pcs": [{"id": "pc1", "name": "THIS PC", "address": "127.0.0.1", "key": new_key(), "text": None, "image": None}],
            "wires": {"pc1": {"text": None, "image": None}}, "devices": []}


def get():
    global _now
    with LOCK:
        if _now is None:
            _now = json.loads(FILE.read_text(encoding="utf-8")) if FILE.exists() else first()
            if not FILE.exists():
                save(_now)
        return _now


def save(new):
    global _now
    with LOCK:
        write(FILE, json.dumps(new, indent=1, ensure_ascii=False))
        _now = new


def write(file, text):
    """Replaces a file in one go, readable by this user only: it can hold keys and chats."""
    file.parent.mkdir(parents=True, exist_ok=True)
    temp = file.with_suffix(".new")
    with open(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        f.write(text)
    temp.replace(file)


def words(value, most, what):
    text = " ".join(str(value or "").split())
    if not text or len(text) > most or not text.isprintable():
        raise ValueError(f"{what} needs 1 to {most} letters.")
    return text


def address(value):
    text = str(value or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?", text):
        raise ValueError(f"'{text}' is not an address. Use a name or a number like 192.168.1.20.")
    return text


def model(value):
    """{"url", "model", "slots"} of a model program, or None."""
    if not value:
        return None
    url = str(value.get("url", "")).strip().rstrip("/")
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.query or parts.fragment:
        raise ValueError(f"'{url}' is not the web address of a model. It looks like http://192.168.1.20:8080")
    return {"url": url, "model": str(value.get("model") or "")[:200], "slots": bool(value.get("slots"))}


def change(new):
    """Takes over what the setup pages may change. Keys are only ever made here."""
    with LOCK:
        old = get()
        known = {p["id"]: p for p in old["pcs"]}
        pcs = []
        if not isinstance(new.get("pcs"), list) or not 1 <= len(new["pcs"]) <= MOST_PCS:
            raise ValueError(f"The office has room for 1 to {MOST_PCS} computers.")
        for p in new["pcs"]:
            before = known.get(p.get("id"))
            pcs.append({"id": before["id"] if before else "pc" + secrets.token_hex(4), "name": words(p.get("name"), 12, "A computer's name").upper(),
                        "address": address(p.get("address")), "key": before["key"] if before else new_key(),
                        "text": model(p.get("text")), "image": model(p.get("image"))})
        if pcs[0]["id"] != "pc1":
            raise ValueError("The first computer must be this one.")
        if len({p["id"] for p in pcs}) < len(pcs) or len({p["name"] for p in pcs}) < len(pcs):
            raise ValueError("Give every computer its own name.")
        wires = {}
        for p in pcs:
            asked = (new.get("wires") or {}).get(p["id"]) or {}
            wires[p["id"]] = {}
            for kind in ("text", "image"):
                able = [q["id"] for q in pcs if q[kind]]
                fresh = p[kind] and p["id"] in known and not known[p["id"]][kind]  # its own model has just been linked
                want = None if fresh else asked.get(kind)
                # "" is a wire the user took off; None was never wired: its own model, or else the first one there is
                wires[p["id"]][kind] = want if want == "" or want in able else p["id"] if p["id"] in able else able[0] if able else None
        if new.get("viewers") not in VIEWERS:
            raise ValueError("Choose who can watch.")
        save({**old, "company": words(new.get("company"), 30, "The company name"), "done": bool(new.get("done")), "claude": bool(new.get("claude")),
              "viewers": new["viewers"], "pcs": pcs, "wires": wires})
        return get()


def wired(pc, kind):
    """The computer whose model answers this one, or None."""
    s = get()
    to = s["wires"].get(pc, {}).get(kind)
    return next((p for p in s["pcs"] if p["id"] == to and p[kind]), None)


def add_device(name):
    with LOCK:
        s = get()
        if len(s["devices"]) >= 30:
            raise ValueError("That is the most screens there can be. Remove one first.")
        device = {"id": secrets.token_hex(4), "name": words(name, 24, "A screen's name"), "key": new_key()}
        save({**s, "devices": s["devices"] + [device]})
        return device


def remove_device(which):
    with LOCK:
        s = get()
        save({**s, "devices": [d for d in s["devices"] if d["id"] != which]})


def owner(key):
    """Whose key this is: a computer of the office or a screen."""
    if not key:
        return None
    s = get()
    return next((x for x in s["pcs"] + s["devices"] if secrets.compare_digest(x["key"].encode(), key.encode())), None)
