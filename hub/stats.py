"""What every desk did, for the board in the office: tokens, jobs and working time. The days are kept in data/days.json."""
import json
import os
import re
import shutil
import subprocess
import threading
import time
from datetime import datetime, timedelta

from . import links, settings

FILE = settings.DATA / "days.json"
LOCK = threading.Lock()
_days = None
speeds = {}


def days():
    global _days
    if _days is None:
        try:
            _days = json.loads(FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            _days = {}
    return _days


def add(desk, **amounts):
    with LOCK:
        row = days().setdefault(desk, {}).setdefault(f"{datetime.now():%Y-%m-%d}", {})
        for k, v in amounts.items():
            row[k] = row.get(k, 0) + v


def save():
    with LOCK:
        settings.write(FILE, json.dumps(days()))


def row(desk, name, working):
    with LOCK:
        mine = days().get(desk, {})
        today = mine.get(f"{datetime.now():%Y-%m-%d}", {})
        return {"desk": name, "speed": round(speeds.get(desk, 0), 1) if working else 0, "total": sum(d.get("wrote", 0) for d in mine.values()),
                **{k: today.get(k, 0) for k in ("read", "wrote", "jobs", "busy")}}


class Slot:
    """Follows a llama.cpp server, which also says what it does for others. Its counters start again with every job."""
    def __init__(self):
        self.task, self.wrote, self.at = None, 0, 0.0

    def see(self, desk, slot, now):
        part = slot.get("next_token") or {}
        wrote = (part[0] if isinstance(part, list) else part).get("n_decoded") or 0
        new, task = {}, slot.get("id_task", -1)
        if task != self.task:
            if self.task is not None and task >= 0:
                new = {"jobs": 1, "read": slot.get("n_prompt_tokens") or 0}
            self.task, self.wrote = task, 0
        more = max(0, wrote - self.wrote)
        if more:
            new["wrote"] = more
            if self.wrote:
                speeds[desk] = more / max(0.1, now - self.at)
            self.wrote = wrote
        self.at = now
        if new:
            add(desk, **new)
        return wrote


def graphics():
    if not shutil.which("nvidia-smi"):
        return ""
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=10, **links.HIDDEN).stdout.splitlines()[0]
        load, used, total, heat = map(float, out.split(","))
        return f"GPU {load:.0f}%  {used / 1024:.1f}/{total / 1024:.0f} GB  {heat:.0f} C"
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return ""


def limit(text, now):
    """Claude's 5-hour limit out of what /usage prints: "Current session: 81% used ... resets Dec 27, 6:40pm"."""
    m = re.search(r"Current session: (\d+)% used.*?resets (?:(\w{3} \d+), )?(\d+)(?::(\d+))?(am|pm)", text)
    if not m:
        return None
    used, day, hour, minute, half = m.groups()
    at = now.replace(hour=int(hour) % 12 + 12 * (half == "pm"), minute=int(minute or 0), second=0, microsecond=0)
    if day:
        month = datetime.strptime(f"{day} 2000", "%b %d %Y")
        at = at.replace(month=month.month, day=month.day, year=now.year + (month.month < now.month))
    elif at < now:
        at += timedelta(days=1)
    return {"used": int(used), "resets": int(at.timestamp())}


def claude_limit():
    """/usage asks no model, so it uses nothing up."""
    program = shutil.which("claude")
    if not program:
        return None
    try:
        return limit(subprocess.run([program, "-p", "/usage", "--no-session-persistence"], stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8",
                                    errors="replace", timeout=90, cwd=os.path.expanduser("~"), **links.HIDDEN).stdout, datetime.now())
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
