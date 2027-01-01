#!/usr/bin/env python3
"""Agent Office: a live office for the AI models on your own computers. Start it with: python office.py
It needs Python 3.9 or newer and nothing else. Settings, chats and pictures stay in the data folder beside this file."""
import sys

if sys.version_info < (3, 9):
    sys.exit("Agent Office needs Python 3.9 or newer. Get it at https://www.python.org/downloads/")

import argparse
import base64
import json
import os
import shutil
import socket
import subprocess
import threading
import time
import webbrowser
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from hub import desks, links, settings, shield, stats
from hub.claude import Claude

WEB = Path(__file__).resolve().parent / "web"
KINDS = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml"}
PORT = 8790
state = {"agents": [], "graphics": "", "usage": None}
wifi = {"server": None, "address": "", "trouble": ""}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60

    def log_message(self, *_):
        pass  # what people ask is private

    # Who is asking: this computer itself, a linked computer or screen (by its key), or nobody

    def identify(self):
        host = (self.headers.get("Host") or "").lower()
        # Tailscale passes requests on from here too, but always says for whom. A wrong Host is a website trying to get in
        here = self.client_address[0] in ("127.0.0.1", "::1") and not any(h.lower().startswith("x-forwarded") for h in self.headers) \
            and host in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")
        key = (self.headers.get("Authorization") or "").partition("Bearer ")[2].strip()
        if not key:
            try:
                cookie = SimpleCookie(self.headers.get("Cookie") or "").get("office")
                key = cookie.value if cookie else ""
            except CookieError:
                key = ""
        self.owner = settings.owner(key)
        self.admin = here
        self.pc = self.owner["id"] if self.owner and "address" in self.owner else "pc1"
        return here or bool(self.owner)

    def do_GET(self):
        url = urlsplit(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        known = self.identify()
        try:
            if url.path == "/" and query.get("key"):
                return self.enter(query["key"])
            if url.path == "/" or url.path.startswith("/web/"):
                return self.page("index.html" if url.path == "/" else url.path[5:])
            if not known:
                return self.reply({"error": "Open this with the link from the office's own computer: Settings, Screens."}, 401)
            if url.path == "/state":
                return self.reply(self.office())
            if url.path == "/chat":
                return self.reply({"lines": desks.chats().get(self.desk(query.get("desk")), [])[-100:]})
            if url.path == "/images":
                return self.reply({"images": desks.pictures()})
            if url.path.startswith("/image/"):
                file = desks.picture(unquote(url.path[7:]))
                return self.send(file.read_bytes(), "image/png", 200, {"Cache-Control": "private, max-age=86400"}) if file else self.reply({"error": "That picture is gone."}, 404)
            if url.path == "/v1/models":
                to = {k: settings.wired(self.pc, k) for k in ("text", "image")}
                return self.reply({"object": "list", "data": [{"id": p[k]["model"] or k, "object": "model", "owned_by": p["name"]} for k, p in to.items() if p]})
            if url.path == "/shield":
                return self.reply(shield.totals())
            if self.admin and url.path == "/shield/items":  # who visits what is for the office's own computer only
                return self.reply(shield.items())
            if self.admin and url.path == "/settings":
                return self.reply(self.settings())
            if self.admin and url.path == "/tailscale":
                return self.reply({**links.status(), "said": links.sign_in_said()})
            if self.admin and url.path == "/record":
                a = next((a for a in state["agents"] if a["key"] == query.get("key")), None)
                return self.reply({"prompt": a.get("prompt", ""), "log": a.get("log", [])} if a else {"prompt": "", "log": []})
            self.reply({"error": "There is nothing here."}, 404)
        except ValueError as e:
            self.reply({"error": str(e)}, 400)
        except OSError:
            self.close_connection = True

    def do_POST(self):
        known = self.identify()
        try:
            length = int(self.headers.get("Content-Length") or 0)
            # Another website cannot send this kind without asking first, and nobody answers it
            if not known or (self.headers.get("Content-Type") or "").split(";")[0].strip() != "application/json" or not 0 < length < 8_000_000:
                self.close_connection = True  # the body was not read
                return self.reply({"error": "Not allowed." if known else "Open this with the link from the office's own computer."}, 400 if known else 401)
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError("The request makes no sense.")
            path = urlsplit(self.path).path
            if path == "/v1/chat/completions":
                return self.pass_on(body)
            if path == "/v1/images/generations":
                name, picture = desks.draw(self.pc, body.get("prompt"), body.get("size"))
                return self.reply({"created": int(time.time()), "data": [{"b64_json": base64.b64encode(picture).decode()}]})
            if path == "/chat":
                desks.ask(self.desk(body.get("desk")), body.get("message"))
                return self.reply({"ok": True})
            if path == "/chat/clear":
                desks.clear(self.desk(body.get("desk")))
                return self.reply({"ok": True})
            action = {"/settings": self.change, "/find": lambda b: {"found": links.find(settings.address(b.get("address")))}, "/try": self.attempt, "/check": self.check,
                      "/tailscale/signin": lambda b: links.sign_in() or {"ok": True}, "/screens/add": lambda b: settings.add_device(b.get("name")) and self.settings(),
                      "/screens/remove": lambda b: settings.remove_device(b.get("id")) or self.settings(), "/image/delete": self.delete,
                      "/shield/link": lambda b: shield.link(b) or self.settings(), "/shield/unlink": lambda b: shield.unlink() or self.settings(),
                      **{"/shield/" + what: lambda b, what=what: shield.act(what, b) for what in ("allow", "undo", "keep", "unkeep", "pause")}}.get(path)
            if not action or not self.admin:
                return self.reply({"error": "Only the office's own computer can do that."}, 403)
            self.reply(action(body))
        except desks.Trouble as e:
            self.reply({"error": {"message": str(e)} if self.path.startswith("/v1/") else str(e)}, e.code)
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            self.reply({"error": str(e) if isinstance(e, ValueError) else "The request makes no sense."}, 400)
        except OSError:
            self.close_connection = True

    def desk(self, asked):
        if asked not in {p["id"] for p in settings.get()["pcs"]}:
            raise ValueError("There is no such desk.")
        return asked

    def enter(self, key):
        """A link was opened: the key moves from the address into a cookie, so it is not left in sight."""
        if not settings.owner(key):
            return self.page("index.html")
        self.send(b"", "text/plain", 303, {"Location": "/", "Set-Cookie": f"office={key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000"})

    def office(self):
        s = settings.get()
        private = ("log", "prompt")
        return {"company": s["company"], "done": s["done"], "shield": bool(s.get("shield")), "admin": self.admin, "me": self.pc if self.admin or "address" in (self.owner or {}) else None,
                "sections": ["CLAUDE ONLINE" if s["claude"] else "VISITORS"] + [p["name"] for p in s["pcs"]],
                "agents": [{k: v for k, v in a.items() if k not in private} for a in state["agents"]],
                "pcs": [{"id": p["id"], "name": p["name"], **{k: {"by": to["name"], "model": to[k]["model"].split("/")[-1], "on": desks.online.get((to["id"], k), False)} if to else None
                         for k in ("text", "image") for to in [settings.wired(p["id"], k)]}} for p in s["pcs"]],
                "stats": {"desks": state.get("rows", []), "graphics": state["graphics"]}, "usage": state["usage"]}

    def settings(self):
        s = settings.get()
        base = ""
        if s["viewers"] == "tailscale":
            me = links.status().get("me")
            base = f"http://{me['full']}:{PORT}" if me and me["full"] else ""
        elif s["viewers"] == "wifi" and wifi["server"]:
            base = f"http://{wifi['address']}:{PORT}"
        kept = s.get("shield")
        return {**s, "shield": kept and {"url": kept["url"], "user": kept["user"]}, "base": base, "trouble": wifi["trouble"]}

    def change(self, body):
        old = settings.get()
        settings.change(body)
        open_up(old["viewers"])
        return self.settings()

    def attempt(self, body):
        """Whether an address given by hand has a model behind it."""
        m = settings.model({"url": body.get("url")})
        found = links.look_at(m["url"].removesuffix("/v1"))
        if not found:
            raise ValueError("Nothing answers there. Check the address, and that the model is running and allows other computers.")
        return {"found": found}

    def check(self, body):
        """Sends one real question along a computer's wire."""
        to = desks.need(self.desk(body.get("desk")), "text")
        start = time.time()
        with desks.Job(to, "text", "Saying hello"), desks.open_chat(to, {"messages": [{"role": "user", "content": "Say hello in one word."}], "max_tokens": 400}, 120) as r:
            said = json.load(r)["choices"][0]["message"]
        return {"by": to["name"], "seconds": round(time.time() - start, 1), "said": (said.get("content") or "").strip()[:80]}

    def delete(self, body):
        file = desks.picture(str(body.get("name")))
        if file:
            file.unlink()
        return {"ok": True}

    def pass_on(self, body):
        """Any program that can talk to OpenAI's interface can use this: the computer's key decides which model answers."""
        to = desks.need(self.pc, "text")
        with desks.Job(to, "text", "Working for a program") as job, desks.open_chat(to, body) as r:
            kind = r.headers.get("Content-Type", "application/json")
            if not body.get("stream"):
                data = r.read()
                try:
                    job.wrote(json.loads(data)["usage"]["completion_tokens"])
                except (ValueError, KeyError, TypeError):
                    pass
                return self.send(data, kind)
            self.close_connection = True
            self.send_response(200)
            for k, v in (("Content-Type", kind), ("Cache-Control", "no-store"), ("Connection", "close")):
                self.send_header(k, v)
            self.end_headers()
            for line in r:
                if line.startswith(b"data:") and b"[DONE]" not in line:
                    job.wrote()
                self.wfile.write(line)
                self.wfile.flush()

    def page(self, name):
        file = WEB / name
        if "/" in name or "\\" in name or file.suffix not in KINDS or not file.is_file():
            return self.reply({"error": "There is nothing here."}, 404)
        self.send(file.read_bytes(), KINDS[file.suffix], 200, {"X-Frame-Options": "SAMEORIGIN"} if name == "shield.html" else None)

    def reply(self, body, code=200):
        self.send(json.dumps(body).encode(), "application/json", code)

    def send(self, data, kind, code=200, more=None):
        self.send_response(code)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(data)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                     "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'", **(more or {})}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"  # on Windows that would let a second office take the same port

    def handle_error(self, *_):
        pass  # a page that was closed halfway


def open_up(before=None):
    """Opens or closes the office for other screens, as the settings say."""
    now = settings.get()["viewers"]
    if before == now:
        return
    wifi["trouble"] = ""
    if wifi["server"]:
        wifi["server"].shutdown()
        wifi["server"].server_close()
        wifi["server"] = None
    if before == "tailscale":
        links.share(PORT, False)
    if now == "tailscale":
        wifi["trouble"] = links.share(PORT, True)
    elif now == "wifi":
        wifi["address"] = links.wifi_address()
        try:
            if not wifi["address"]:
                raise OSError("this computer is on no network")
            wifi["server"] = Server((wifi["address"], PORT), Handler)
            threading.Thread(target=wifi["server"].serve_forever, daemon=True).start()
        except OSError as e:
            wifi["trouble"] = f"The office could not open for your Wi-Fi: {e}"


def follow():
    """Keeps the picture of who does what up to date, and adds it up."""
    claude = Claude(lambda wrote, read: stats.add("ceo", wrote=wrote, read=read))
    prompts, turn = {}, 0
    while True:
        try:
            s = settings.get()
            found = claude.agents() if s["claude"] else []
            for a in found:
                if a["office"] == 0 and prompts.setdefault(a["key"], a["prompt"]) != a["prompt"]:
                    prompts[a["key"]] = a["prompt"]
                    stats.add("ceo", jobs=1)
            state["agents"] = found + desks.agents()
            rows = []
            for desk, name in ([("ceo", "CEO")] if s["claude"] else []) + [(p["id"], p["name"]) for p in s["pcs"] if p["text"]]:
                works = any(a["state"] == "working" and (a["office"] == 0 if desk == "ceo" else a["key"] == desk) for a in state["agents"])
                if works:
                    stats.add(desk, busy=1)
                rows.append(stats.row(desk, name, works))
            state["rows"] = rows
            if turn % 10 == 0:
                state["graphics"] = stats.graphics()
            if turn % 30 == 29:
                stats.save()
        except Exception as e:  # one odd file must not stop the office
            print("The office skipped a turn:", type(e).__name__, e, file=sys.stderr)
        turn += 1
        time.sleep(1)


def follow_limit():
    while True:
        if settings.get()["claude"]:
            state["usage"] = stats.claude_limit() or state["usage"]
        else:
            state["usage"] = None
        time.sleep(300)


def show(url):
    """Opens the office in a window of its own if a browser here can do that, else in a tab."""
    if sys.platform == "darwin":
        names = [f"/Applications/{n}.app/Contents/MacOS/{n}" for n in ("Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium")]
    elif os.name == "nt":
        names = [os.path.join(os.environ.get(r, ""), p) for r in ("ProgramFiles(x86)", "ProgramFiles", "LocalAppData") for p in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe")]
    else:
        names = [shutil.which(n) or "" for n in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge", "brave-browser")]
    program = next((n for n in names if n and os.path.isfile(n)), None)
    if program:
        try:
            subprocess.Popen([program, f"--app={url}", "--window-size=1280,800"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            return
        except OSError:
            pass
    webbrowser.open(url)


def main():
    global PORT
    options = argparse.ArgumentParser(description="A live office for the AI models on your own computers.")
    options.add_argument("--port", type=int, default=PORT)
    options.add_argument("--no-window", action="store_true", help="only run; open the address yourself")
    options = options.parse_args()
    PORT = options.port
    url = f"http://127.0.0.1:{PORT}/"
    try:
        server = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        with socket.socket() as s:
            s.settimeout(2)
            if s.connect_ex(("127.0.0.1", PORT)) == 0:
                print(f"Port {PORT} is in use, probably by an office that is already open. Showing that one: {url}")
                return None if options.no_window else show(url)
        raise
    for work in (desks.watch, follow, follow_limit, open_up, shield.watch):
        threading.Thread(target=work, daemon=True).start()
    print(f"Agent Office is open at {url}\nKeep this window open. Press Ctrl+C to close the office.")
    if not options.no_window:
        threading.Timer(0.5, show, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stats.save()
        try:
            shield.end_allowed(True)
        except ValueError:
            pass  # it is not there now; done when the office opens again
        if settings.get()["viewers"] == "tailscale":
            links.share(PORT, False)
        print("The office is closed.")


if __name__ == "__main__":
    main()
