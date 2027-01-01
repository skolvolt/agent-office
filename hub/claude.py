"""Reads Claude Code's own files on this computer, read-only, to show its open sessions and their helpers in the office.
sessions/<pid>.json: one per open session. projects/<folder>/<session>.jsonl: what happened in it. .../subagents/agent-*.jsonl: its helpers."""
import json
import os
import time
from collections import deque
from datetime import datetime
from pathlib import Path

HOME = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
TAIL = 2 << 20  # a transcript can pass 100 MB, so only its end is read at first
KEEP_FINISHED = 20 * 60
SILENT = 15 * 60  # shortcut: a stopped helper is never marked finished, so this long without a word counts as stopped
STALE = 12 * 3600  # an older question no longer lights the lamp
KEYS = ("description", "file_path", "command", "pattern", "query", "url", "summary", "message", "recap", "path", "action", "skill", "title")


def clean(text):
    return " ".join(text.split()[:120])[:600] if isinstance(text, str) else ""


def seconds(stamp):
    try:
        return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return 0


def load(file):
    try:
        return json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def alive(session):
    """A crashed session leaves its file behind."""
    try:
        pid = int(session.get("pid") or 0)
    except (TypeError, ValueError):
        return False
    if pid <= 0:
        return False
    if os.name != "nt":
        try:
            os.kill(pid, 0)
        except PermissionError:
            return True
        except OSError:
            return False
        return True
    import ctypes
    from ctypes import wintypes
    k = ctypes.WinDLL("kernel32")
    k.OpenProcess.restype = wintypes.HANDLE
    k.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
    k.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(ctypes.c_uint64)] * 4
    k.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = k.OpenProcess(0x1000, False, pid)
    if not handle:
        return False
    try:
        code, times = wintypes.DWORD(), [ctypes.c_uint64() for _ in range(4)]
        if not k.GetExitCodeProcess(handle, ctypes.byref(code)) or code.value != 259:
            return False
        # Windows uses process numbers again, so the start must match too
        expected = str(session.get("procStart") or "")
        return not expected.isdigit() or not k.GetProcessTimes(handle, *map(ctypes.byref, times)) or times[0].value == int(expected)
    finally:
        k.CloseHandle(handle)


class Talk:
    """One transcript, followed as it grows."""
    def __init__(self, path):
        self.path, self.at, self.rest = path, None, b""
        self.prompt = self.now = ""
        self.log, self.asked = deque(maxlen=60), None
        self.on_usage = None
        self.last = {}

    def read(self, tail=None):
        try:
            with open(self.path, "rb") as f:
                size = f.seek(0, 2)
                if self.at is None or size < self.at:
                    self.at, self.rest = max(0, size - tail) if tail else 0, b""
                f.seek(self.at)
                new = f.read(64 << 20)
        except OSError:
            return
        self.at += len(new)
        *lines, self.rest = (self.rest + new).split(b"\n")  # a half-written last line waits for its rest
        for line in lines:
            try:
                v = json.loads(line)
            except ValueError:
                continue
            if isinstance(v, dict):
                self.entry(v)

    def entry(self, v):
        message = v.get("message") if isinstance(v.get("message"), dict) else {}
        content = message.get("content")
        blocks = [b for b in content if isinstance(b, dict)] if isinstance(content, list) else []
        self.question(v, blocks)
        if v.get("type") == "last-prompt":
            prompt = clean(v.get("lastPrompt"))
            if prompt and prompt != self.prompt:
                self.prompt = prompt
                self.log.appendleft("ASKED: " + prompt)
        elif v.get("type") == "user" and not self.prompt:
            self.prompt = clean(content) if isinstance(content, str) else clean(blocks[0].get("text")) if blocks else ""
        elif v.get("type") == "assistant":
            for b in blocks:
                if b.get("type") == "thinking":
                    self.now = "Thinking..."
                elif b.get("type") in ("text", "tool_use"):
                    did = clean(b.get("text")) if b["type"] == "text" else tool_line(b)
                    if did:
                        self.now = did
                        self.log.appendleft(did)
            self.usage(v, message)

    def usage(self, v, message):
        """One answer has several lines that repeat its counts, so each is counted once."""
        use = message.get("usage")
        if not isinstance(use, dict) or not self.on_usage:
            return
        now = {"id": message.get("id"), "wrote": use.get("output_tokens") or 0,
               "read": sum(use.get(k) or 0 for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))}
        old = self.last if self.last.get("id") == now["id"] else {}
        self.last = now
        self.on_usage(seconds(v.get("timestamp")), *(max(0, now[k] - old.get(k, 0)) for k in ("wrote", "read")))

    def question(self, v, blocks):
        """Whether a question to the user is open. Messages from helpers and the system are "user" lines too, but only those from a human have that origin."""
        for b in blocks:
            use = b.get("input") if isinstance(b.get("input"), dict) else {}
            if b.get("type") == "tool_use" and b.get("name") in ("AskUserQuestion", "ExitPlanMode"):
                self.asked = (b.get("id"), seconds(v.get("timestamp")))
            elif b.get("type") == "tool_use" and str(b.get("name")).endswith("__wrap_up"):
                self.asked = ("", seconds(v.get("timestamp"))) if use.get("blocked") is True or clean(use.get("ask")) else None
            elif b.get("type") == "tool_result" and self.asked and self.asked[0] and b.get("tool_use_id") == self.asked[0]:
                self.asked = None
        human = lambda x: isinstance(x, dict) and isinstance(x.get("origin"), dict) and x["origin"].get("kind") == "human"
        if v.get("type") == "user" and human(v) or v.get("type") == "attachment" and human(v.get("attachment")):
            self.asked = None


def tool_line(block):
    name = str(block.get("name") or "tool").split("__")[-1]
    use = block.get("input") if isinstance(block.get("input"), dict) else {}
    what = next((c for c in (clean(use.get(k)) for k in KEYS) if c), "")
    return f"{name}: {what}" if what else name


class Claude:
    def __init__(self, on_usage=None):
        self.talks, self.on_usage, self.started = {}, on_usage, time.time()

    def talk(self, path, tail=None):
        t = self.talks.get(path)
        if not t:
            t = self.talks[path] = Talk(path)
            # Only what is used from now on is counted: what came before may have been counted already
            t.on_usage = lambda at, wrote, read: self.on_usage(wrote, read) if self.on_usage and at >= self.started else None
        t.read(tail)
        return t

    def agents(self):
        """The open sessions, each followed by its helpers. The first session is the CEO."""
        all_, now, used = [], time.time(), set()
        sessions = [s for s in map(load, (HOME / "sessions").glob("*.json")) if isinstance(s, dict) and alive(s)]
        for s in sorted(sessions, key=lambda s: str(s.get("startedAt") or "")):
            name = str(s.get("sessionId") or "")
            path = next((HOME / "projects").glob(f"*/{name}.jsonl"), None) if name and name.replace("-", "").isalnum() else None
            if not path:
                continue  # it has not been asked anything yet
            t = self.talk(path, TAIL)
            used.add(path)
            waiting = bool(t.asked and now < t.asked[1] + STALE)
            all_.append({"key": name, "section": 0, "office": None if all_ else 0, "state": "working" if s.get("status") == "busy" else "idle",
                         "role": "Claude session", "task": clean(s.get("name")) or "Claude", "now": t.now, "waiting": waiting, "prompt": t.prompt, "log": list(t.log)})
            for file in sorted((path.with_suffix("") / "subagents").glob("*.jsonl")):
                try:
                    quiet = now - file.stat().st_mtime
                except OSError:
                    continue
                if quiet > KEEP_FINISHED or len(all_) > 24:
                    continue
                h, about = self.talk(file), load(file.with_suffix("").with_suffix(".meta.json"))
                used.add(file)
                all_.append({"key": f"{name}/{file.stem}", "section": 0, "office": None, "state": "finished" if about.get("finished") is True or quiet > SILENT else "working",
                             "role": f"Helper ({about.get('agentType') or 'agent'})", "task": clean(about.get("description")) or "Helper", "now": h.now, "waiting": False,
                             "prompt": h.prompt, "log": list(h.log)})
        self.talks = {k: v for k, v in self.talks.items() if k in used}
        return all_
