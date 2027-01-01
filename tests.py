"""Checks the office with pretend models, in a folder of its own: python tests.py"""
import base64
import json
import os
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True) if "ignore_cleanup_errors" in tempfile.TemporaryDirectory.__init__.__code__.co_varnames else tempfile.TemporaryDirectory()
os.environ["AGENT_OFFICE_DATA"] = folder.name
import office
from hub import claude, desks, gate, settings, shield, stats

drawn = []


class Model(BaseHTTPRequestHandler):
    """A chat model and an image model in one."""
    def log_message(self, *_):
        pass

    def out(self, body, code=200):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.out({"data": [{"id": "tiny-chat"}]} if self.path == "/v1/models" else {}, 200 if self.path == "/v1/models" else 404)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path.startswith("/sdapi"):
            drawn.append(body["prompt"])
            return self.out({"images": [base64.b64encode(b"a picture").decode()]})
        assert body["model"] == "tiny-chat", "the model's own name must go in"
        last = body["messages"][-1]["content"]
        if "BLOCK or OK" in last:
            return self.out({"choices": [{"message": {"content": "BLOCK" if "trick" in last else "OK"}}]})
        words = [f"{len(body['messages'])} ", "heard ", last]
        if body.get("stream"):
            return self.out(b"".join(b"data: " + json.dumps({"choices": [{"delta": {"content": w}}]}).encode() + b"\n\n" for w in words) + b"data: [DONE]\n\n")
        self.out({"choices": [{"message": {"content": "".join(words)}}], "usage": {"completion_tokens": 3}})


def serve(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_port


model = f"http://127.0.0.1:{serve(ThreadingHTTPServer(('127.0.0.1', 0), Model))}"
office.PORT = serve(office.Server(("127.0.0.1", 0), office.Handler))
BASE = f"http://127.0.0.1:{office.PORT}"


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def call(path, body=None, **headers):
    """The answer's code and body."""
    data = None if body is None else body if isinstance(body, bytes) else json.dumps(body).encode()
    headers = {"Content-Type": "application/json", **{k.replace("_", "-"): v for k, v in headers.items()}}
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({}), Stay).open(urllib.request.Request(BASE + path, data, headers), timeout=20) as r:
            raw, code = r.read(), r.status
    except urllib.error.HTTPError as e:
        raw, code = e.read(), e.code
        if code == 303:
            return code, dict(e.headers)
    try:
        return code, json.loads(raw)
    except ValueError:
        return code, raw


def wait_for(desk):
    for _ in range(100):
        lines = call("/chat?desk=" + desk)[1]["lines"]
        if lines and not lines[-1].get("busy"):
            return lines
        time.sleep(0.05)
    raise AssertionError("no answer")


# Settings: what the setup pages send is checked, and keys are only made here
s = call("/settings")[1]
assert not s["done"] and len(s["pcs"]) == 1
m = {"url": model, "model": "tiny-chat", "slots": False}
pc = {"id": "new", "name": "laptop", "address": "192.168.1.20", "key": "mine"}
s = call("/settings", {**s, "company": "  Søren   & Co ", "claude": False, "pcs": s["pcs"] + [pc]})[1]
one, two = s["pcs"]
assert s["company"] == "Søren & Co" and two["name"] == "LAPTOP" and two["key"] != "mine" and two["id"] != "new"
for bad in ({"company": " "}, {"company": "x" * 31}, {"pcs": []}, {"pcs": [two]}, {"pcs": [one] * 7}, {"viewers": "everyone"}, {"pcs": [one, {**two, "name": "this pc"}]},
            {"pcs": [one, {**two, "address": "a b; rm"}]}, {"pcs": [{**one, "text": {"url": "file:///etc/passwd"}}]}):
    assert call("/settings", {**s, **bad})[0] == 400, bad
assert settings.get()["company"] == "Søren & Co", "a refused change changes nothing"

# Wires: the first model answers everyone, a computer's own model goes first, and an unplugged wire stays unplugged
s = call("/settings", {**s, "pcs": [{**one, "text": m}, two]})[1]
assert [s["wires"][p["id"]]["text"] for p in s["pcs"]] == ["pc1", "pc1"]
one, two = s["pcs"]
s = call("/settings", {**s, "pcs": [one, {**two, "text": m, "image": m}]})[1]
assert s["wires"][two["id"]] == {"text": two["id"], "image": two["id"]} and s["wires"]["pc1"] == {"text": "pc1", "image": two["id"]}
s["wires"][two["id"]]["text"] = ""
s = call("/settings", s)[1]
assert call("/settings", s)[1]["wires"][two["id"]]["text"] == ""
assert call("/chat", {"desk": two["id"], "message": "hi"})[0] == 503

# Chats: remembered until cleared
assert call("/chat", {"desk": "pc1", "message": "hello"})[0] == 200
assert wait_for("pc1")[-1]["text"] == "1 heard hello"
call("/chat", {"desk": "pc1", "message": "again"})
assert wait_for("pc1")[-1]["text"] == "3 heard again"
call("/chat/clear", {"desk": "pc1"})
call("/chat", {"desk": "pc1", "message": "new"})
assert wait_for("pc1")[-1]["text"] == "1 heard new"
assert stats.row("pc1", "x", True)["jobs"] >= 3 and call("/chat?desk=nobody")[0] == 400

# Pictures: checked first, by the list and by the model; nothing is drawn when the check says no or cannot be made
call("/chat", {"desk": "pc1", "message": "/image a red lighthouse"})
name = wait_for("pc1")[-1]["image"]
assert call("/image/" + name) == (200, b"a picture") and drawn == ["a red lighthouse"]
for no in ("a 12 year old", "a te<b></b>enager", "a trick for the model"):
    assert call("/v1/images/generations", {"prompt": no})[0] == 400, no
assert len(drawn) == 1 and call("/image/..%2Foffice.json")[0] == 404
for ok in ("a 35 year old woman reading", "a village with 12 houses"):
    assert not gate.YOUNG.search(ok), ok
checker, settings._now["pcs"][0]["text"]["url"] = m["url"], "http://127.0.0.1:9"
assert call("/v1/images/generations", {"prompt": "a boat"})[0] == 503 and len(drawn) == 1
settings._now["pcs"][0]["text"]["url"] = checker

# Who may do what. A request that Tailscale passed on counts as from outside, and so does one for another name
outside = {"X_Forwarded_For": "100.64.0.9"}
for headers in (outside, {"Host": "evil.example"}, {**outside, "Authorization": "Bearer wrong"}):
    assert call("/state", **headers)[0] == 401 and call("/settings", s, **headers)[0] == 401 and call("/chat?desk=pc1", **headers)[0] == 401
phone = call("/screens/add", {"name": "Phone"})[1]["devices"][0]
code, sent = call("/?key=" + phone["key"], **outside)
assert code == 303 and sent["Location"] == "/" and "HttpOnly" in sent["Set-Cookie"]
mine = {**outside, "Cookie": sent["Set-Cookie"].split(";")[0]}
code, seen = call("/state", **mine)
assert code == 200 and not seen["admin"] and "key" not in json.dumps([list(p) for p in seen["pcs"]])
for path in ("/settings", "/find", "/try", "/check", "/screens/add", "/screens/remove", "/image/delete", "/tailscale/signin"):
    assert call(path, {"name": "x", "address": "127.0.0.1"}, **mine)[0] == 403, path
assert call("/settings", **mine)[0] == 404 and call("/tailscale", **mine)[0] == 404 and call("/record?key=x", **mine)[0] == 404
call("/screens/remove", {"id": phone["id"]})
assert call("/state", **mine)[0] == 401, "a removed screen is shut out"
# Another website's form cannot do anything here
assert call("/chat/clear", b'{"desk":"pc1"}', Content_Type="text/plain")[0] == 400

# The ad blocker: linked only when the sign-in works, and its password never comes back
class AdGuard(BaseHTTPRequestHandler):
    """An AdGuard Home with one rule of the user's own."""
    log_message, right = Model.log_message, "Basic " + base64.b64encode("me:sécret".encode()).decode()
    rules, on, tries = ["||mine.example^"], True, 0

    def out(self, body, code=200):
        Model.out(self, body, code)

    def do_GET(self):
        AdGuard.tries += 1
        if self.headers.get("Authorization") != self.right:
            return self.out({}, 401)
        at = time.strftime("%Y-%m-%dT%H:%M:%S.123456789Z", time.gmtime())
        line = lambda host, which, reason="FilteredBlackList": {"time": at, "client": "192.168.1.20", "question": {"name": host}, "reason": reason, "rules": [{"filter_list_id": which}]}
        what = self.path.split("?")[0].replace("/control/", "")
        self.out({"status": {"protection_enabled": self.on, "running": True, "protection_disabled_duration": 0 if self.on else 300000, "dns_port": 9},
                  "stats": {"num_dns_queries": 1000, "num_blocked_filtering": 150, "num_replaced_safebrowsing": 2, "time_units": "hours", "dns_queries": [0] * 24, "top_clients": [{"192.168.1.20": 900}]},
                  "filtering/status": {"enabled": True, "user_rules": self.rules, "filters": [{"id": 1, "name": "Ads", "enabled": True, "rules_count": 9, "last_updated": at}, {"id": 2, "name": "Phishing list", "enabled": True, "rules_count": 9, "last_updated": at}]},
                  "filtering/check_host": {"reason": "FilteredBlackList" if "doubleclick" in self.path else "NotFilteredNotFound"},
                  "querylog": {"data": [line("login.shop.example", 1), line("ads.example", 1), line("evil.example", 2), line("worse.example", 1, "FilteredSafeBrowsing"), line("stats.g.doubleclick.net", 1)]}}[what])

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path.endswith("set_rules"):
            AdGuard.rules = body["rules"]
        else:
            AdGuard.on = body["enabled"]
        self.out(b"OK")


blocker = f"127.0.0.1:{serve(ThreadingHTTPServer(('127.0.0.1', 0), AdGuard))}"
sign = {"url": blocker + "/login.html", "user": "me", "password": "sécret"}
assert not call("/state")[1]["shield"] and "error" in call("/shield")[1] and call("/shield/items")[0] == 400
for bad in ({"password": "x"}, {"url": model}, {"url": "127.0.0.1:9"}, {"url": "file:///etc/passwd"}, {"url": ""}):
    assert call("/shield/link", {**sign, **bad})[0] == 400 and not settings.get().get("shield"), bad
linked = call("/shield/link", sign)
assert linked[0] == 200 and linked[1]["shield"] == {"url": "http://" + blocker, "user": "me"}
assert call("/settings", linked[1])[0] == 200 and settings.get()["shield"]["password"] == "sécret", "saving other settings keeps the link"

# What was blocked is sorted, and only the office's own computer sees it or may change anything
seen = call("/shield/items")[1]
assert {x["host"]: x["level"] for x in seen["items"]} == {"login.shop.example": "review", "ads.example": "routine", "evil.example": "danger", "worse.example": "danger", "stats.g.doubleclick.net": "routine"}
assert seen["stats"] == {"threats": 2, "other": 3} and seen["items"][0]["devices"] == ["LAPTOP"] and seen["health"]["checks"][0]["state"] == "ok"
tablet = {**outside, "Authorization": "Bearer " + call("/screens/add", {"name": "Tablet"})[1]["devices"][-1]["key"]}
few = call("/shield", **tablet)[1]
assert few == {"on": True, "total": 1000, "blocked": 152, "span": "24 hours"} and call("/shield/items", **tablet)[0] == 404
for what in ("link", "unlink", "allow", "undo", "keep", "unkeep", "pause"):
    assert call("/shield/" + what, {"host": "ads.example", "minutes": 15}, **tablet)[0] == 403, what

# A new threat or review sounds once on the office's own computer, and not again when it comes back within the hour
heard = []
shield.play = heard.append
shield.alert(), shield.alert()
assert heard == ["danger"], "a threat goes before a review"
shield._told.clear()
site = lambda host, level, **more: {"host": host, "level": level, **more}
assert [shield.news(found, at) for found, at in (([site("a", "routine"), site("k", "routine", kept=True), site("t", "danger", kept=True)], 0), ([site("r", "review")], 30), ([site("r", "review")], 60),
        ([site("r", "danger")], 90), ([], 120), ([site("r", "review")], 150), ([], 9999), ([site("r", "review")], 9999))] == [None, "review", None, "danger", None, None, None, "review"]

# Allowing adds one rule and takes only that one away again; a dangerous site is never let through for long
allow = lambda host, minutes: call("/shield/allow", {"host": host, "minutes": minutes})[0]
made = "@@||login.shop.example^$important"
for host, minutes in (("evil.example", 60), ("evil.example", 0), ("worse.example", 0), ("never-seen.example", 15), ("a^b.example", 15), ("login.shop.example\n||x", 15), ("login.shop.example", 7)):
    assert allow(host, minutes) == 400, (host, minutes)
assert AdGuard.rules == ["||mine.example^"]
assert allow("login.shop.example", 15) == 200 and AdGuard.rules == ["||mine.example^", made]
assert call("/shield/items")[1]["allowed"][0]["host"] == "login.shop.example"
shield.end_allowed()
assert made in AdGuard.rules, "its time is not up"
now = shield.load()
now["allowed"]["login.shop.example"] = time.time() - 1
shield.save(now)
shield.end_allowed()
assert AdGuard.rules == ["||mine.example^"] and not shield.load()["allowed"]
assert allow("ads.example", 0) == 200 and allow("login.shop.example", 60) == 200
shield.end_allowed(True)
assert AdGuard.rules == ["||mine.example^", "@@||ads.example^$important"], "closing the office ends what was for a while, not what is for always"
assert call("/shield/undo", {"host": "ads.example"})[0] == call("/shield/undo", {"host": "mine.example"})[0] == 200 and AdGuard.rules == ["||mine.example^"]
call("/shield/keep", {"host": "evil.example"})
assert next(x for x in call("/shield/items")[1]["items"] if x["host"] == "evil.example")["kept"]
assert call("/shield/pause", {"minutes": 99})[0] == 400 and call("/shield/pause", {"minutes": 5})[0] == 200 and not AdGuard.on
assert call("/shield/items")[1]["health"]["state"] == "paused" and call("/shield/pause", {"minutes": 0})[0] == 200 and AdGuard.on

# A password that stops working is not tried over and over: AdGuard Home would shut this computer out
AdGuard.right = "changed"
shield._cache.clear()
assert call("/shield/items")[0] == 400
tries = AdGuard.tries
assert "error" in call("/shield")[1] and call("/shield/items")[0] == 400 and AdGuard.tries == tries
assert call("/shield/unlink", {"go": True})[1]["shield"] is None and not call("/state")[1]["shield"]

# Other programs: the key says whose wires are used
s["wires"][two["id"]]["text"] = "pc1"
call("/settings", s)
ask = {"model": "whatever", "messages": [{"role": "user", "content": "x"}]}
key = {**outside, "Authorization": "Bearer " + two["key"]}
assert call("/v1/chat/completions", ask, **key)[1]["choices"][0]["message"]["content"] == "1 heard x"
assert b"[DONE]" in call("/v1/chat/completions", {**ask, "stream": True}, **key)[1]
assert call("/v1/models", **key)[1]["data"][0]["owned_by"] == "THIS PC"
assert call("/check", {"desk": "pc1"})[1]["by"] == "THIS PC"

# Claude Code's transcripts
t = claude.Talk("")
tool = lambda name, use: {"type": "assistant", "timestamp": "2026-01-02T03:04:05.678Z", "message": {"id": "a", "content": [{"type": "tool_use", "id": "t1", "name": name, "input": use}]}}
t.entry({"type": "user", "message": {"content": "Find the\nbug"}})
t.entry(tool("mcp__pc__Look", {"query": "here"}))
assert (t.prompt, t.now) == ("Find the bug", "Look: here")
t.entry(tool("AskUserQuestion", {}))
t.entry({"type": "user", "origin": {"kind": "task-notification"}, "message": {"content": "x"}})
assert t.asked[1] == 1767323045.678
t.entry({"type": "user", "origin": {"kind": "human"}, "message": {"content": "x"}})
assert t.asked is None
counted = []
t.on_usage = lambda at, wrote, read: counted.append((wrote, read))
for out in (5, 20):
    t.entry({"type": "assistant", "message": {"id": "b", "content": [], "usage": {"input_tokens": 1, "output_tokens": out}}})
assert counted == [(5, 1), (15, 0)]
assert claude.alive({"pid": os.getpid()}) and not claude.alive({"pid": 0})
now = stats.datetime(2026, 12, 31, 22)
assert stats.limit("Current session: 81% used, resets Jan 1, 12am (X)", now) == {"used": 81, "resets": int(stats.datetime(2027, 1, 1).timestamp())}
assert desks.recent([{"role": "user", "text": "a" * 29990}, {"role": "assistant", "text": "b"}, {"role": "user", "text": "c" * 20}]) == [{"role": "user", "content": "c" * 20}]
if os.name != "nt":
    assert settings.FILE.stat().st_mode & 0o077 == 0, "only this user may read the keys"
print("All checks passed.")
