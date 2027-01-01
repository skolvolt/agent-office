"""Tailscale, and finding the model programs on a computer."""
import json
import os
import shutil
import socket
import subprocess
import threading
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

HIDDEN = {"creationflags": 0x08000000} if os.name == "nt" else {}
# No system proxy: these are this user's own machines
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
# Where the usual programs listen: llama.cpp, Ollama, LM Studio, vLLM and others, Stable Diffusion web UIs
PORTS = (8080, 11434, 1234, 8000, 8081, 8083, 5000, 5001, 7860)
PLACES = (r"C:\Program Files\Tailscale\tailscale.exe", "/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/usr/bin/tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale")


def fetch(url, body=None, wait=4):
    data = None if body is None else json.dumps(body).encode()
    with OPENER.open(urllib.request.Request(url, data, {"Content-Type": "application/json"}), timeout=wait) as r:
        return json.loads(r.read(64 << 20))


def program():
    return shutil.which("tailscale") or next((p for p in PLACES if os.path.exists(p)), None)


def tailscale(*words, wait=15):
    """What the command said and whether it worked. On a Mac the app itself is the command when this variable is set."""
    try:
        done = subprocess.run([program(), *words], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=wait,
                              encoding="utf-8", errors="replace", env={**os.environ, "TAILSCALE_BE_CLI": "1"}, **HIDDEN)
        return done.stdout.strip(), done.returncode == 0
    except subprocess.TimeoutExpired as e:
        return (e.stdout or b"").decode("utf-8", "replace").strip() if isinstance(e.stdout, (bytes, type(None))) else e.stdout.strip(), False
    except (OSError, TypeError) as e:
        return str(e), False


def status():
    if not program():
        return {"state": "missing"}
    said, _ = tailscale("status", "--json")
    try:
        s = json.loads(said[said.index("{"):])
    except ValueError:
        return {"state": "stopped", "said": said[:300]}
    state = {"Running": "running", "NeedsLogin": "signin", "NeedsMachineAuth": "approval"}.get(s.get("BackendState"), "stopped")
    found = {"state": state, "url": s.get("AuthURL") or ""}
    if state == "running":
        machine = lambda m: {"name": m.get("DNSName", "").split(".")[0] or m.get("HostName", ""), "full": m.get("DNSName", "").rstrip("."),
                             "address": next((a for a in m.get("TailscaleIPs") or [] if ":" not in a), ""), "online": bool(m.get("Online")), "system": m.get("OS", "")}
        found["me"] = machine(s["Self"])
        found["others"] = sorted((machine(m) for m in (s.get("Peer") or {}).values() if not m.get("Expired")), key=lambda m: (not m["online"], m["name"]))
    return found


_signing = {"said": "", "busy": False}


def sign_in():
    """Opens the way to sign in. The page to sign in on turns up in status(); nobody's password comes past here."""
    def run():
        _signing["said"] = ""
        said, good = tailscale("up", wait=600)
        _signing.update(said="" if good else said[-400:], busy=False)
    if not _signing["busy"]:
        _signing["busy"] = True
        threading.Thread(target=run, daemon=True).start()


def sign_in_said():
    return _signing["said"]


def share(port, on):
    """Lets the user's own Tailscale machines reach the office; returns what went wrong, if anything."""
    if not on:
        if program():
            tailscale("serve", f"--http={port}", "off")
        return ""
    said, good = tailscale("serve", "--bg", f"--http={port}", f"http://127.0.0.1:{port}")
    return "" if good else said[-400:] or "Tailscale did not answer."


def wifi_address():
    """This computer's address on the home network. Nothing is sent: it only asks which way out would be used."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))
            return s.getsockname()[0]
        except OSError:
            return ""


def look_at(url):
    """What kind of model program answers here, if any."""
    place = urlsplit(url)
    try:  # a firewall that stays silent would cost the whole wait three times
        socket.create_connection((place.hostname, place.port or (443 if place.scheme == "https" else 80)), 2).close()
    except (OSError, ValueError):
        return []
    found = []
    try:
        names = [m["id"] for m in fetch(url + "/v1/models", wait=2.5)["data"] if "embed" not in m["id"].lower()]
    except (OSError, ValueError, KeyError, TypeError):
        names = []
    try:
        pictures = [m.get("model_name") or m.get("title") or "image model" for m in fetch(url + "/sdapi/v1/sd-models", wait=2.5)]
    except (OSError, ValueError, AttributeError, TypeError):
        pictures = []
    found += [{"kind": "image", "url": url, "model": n, "slots": False} for n in pictures]
    if names and not pictures:  # picture programs also list themselves under /v1/models
        try:
            slots = isinstance(fetch(url + "/slots", wait=2.5), list)
        except (OSError, ValueError):
            slots = False
        found += [{"kind": "text", "url": url, "model": n, "slots": slots} for n in names]
    return found


def find(address):
    with ThreadPoolExecutor(len(PORTS)) as pool:
        return [f for some in pool.map(lambda p: look_at(f"http://{address}:{p}"), PORTS) for f in some][:40]
