"""The model desks: who is on, who is busy, the chats with them and the pictures they make."""
import base64
import binascii
import json
import re
import threading
import time
import urllib.error

from . import gate, links, settings, stats

CHATS = settings.DATA / "chats.json"
IMAGES = settings.DATA / "images"
ROOM = 30000  # shortcut: letters of a chat sent along, about 8,000 tokens; raise it for models that hold more
LOCK = threading.RLock()
online, slots = {}, {}  # by (computer, kind), and by computer what its llama.cpp says
working = {}  # by (computer, kind): {"jobs", "tokens", "what", "at"}
_chats = None


class Trouble(Exception):
    """Something to tell the user, in plain words."""
    def __init__(self, text, code=503):
        super().__init__(text)
        self.code = code


def chats():
    global _chats
    with LOCK:
        if _chats is None:
            try:
                _chats = json.loads(CHATS.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                _chats = {}
            for lines in _chats.values():
                for line in lines:
                    line.pop("busy", None)  # it was cut off when the office closed
        return _chats


class Job:
    """Marks a desk as busy and counts what it writes."""
    def __init__(self, pc, kind, what):
        self.key, self.what, self.tokens, self.start = (pc["id"], kind), what, 0, None
        self.counts = kind == "text" and not pc["text"]["slots"]

    def __enter__(self):
        with LOCK:
            w = working.setdefault(self.key, {"jobs": 0, "tokens": 0})
            w.update(jobs=w["jobs"] + 1, tokens=0, what=self.what, at=time.time())
        return self

    def wrote(self, more=1):
        self.tokens += more
        self.start = self.start or time.time()
        working[self.key]["tokens"] = self.tokens
        if self.counts and time.time() - self.start > 0.5:
            stats.speeds[self.key[0]] = self.tokens / (time.time() - self.start)

    def __exit__(self, *_):
        with LOCK:
            working[self.key].update(jobs=working[self.key]["jobs"] - 1, at=time.time())
        if self.counts:
            stats.add(self.key[0], jobs=1, wrote=self.tokens)


def need(pc, kind):
    to = settings.wired(pc, kind)
    if not to:
        raise Trouble("No chat model is connected to this computer. Connect one in Settings, Connections." if kind == "text"
                      else "No image model is connected to this computer. Connect one in Settings, Connections.")
    return to


def explain(e, to, kind):
    name, what = to["name"], "chat" if kind == "text" else "image"
    if isinstance(e, urllib.error.HTTPError):
        said = e.read(300).decode("utf-8", "replace")
        return Trouble(f"{name}'s {what} model refused: {said or e.code}", 502)
    if isinstance(e, (TimeoutError, links.socket.timeout)):
        return Trouble(f"{name}'s {what} model took too long to answer.", 504)
    return Trouble(f"{name}'s {what} model does not answer. Is that computer on, and the model running?")


def open_chat(to, body, wait=600):
    """The model's answer, still coming in. The model's own name goes in: a caller need not know it."""
    body = {**body, "model": to["text"]["model"] or body.get("model", "")}
    req = links.urllib.request.Request(to["text"]["url"] + "/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        return links.OPENER.open(req, timeout=wait)
    except OSError as e:
        raise explain(e, to, "text")


def piece(line):
    """The new words in one line of a streamed answer."""
    if not line.startswith(b"data:") or b"[DONE]" in line:
        return ""
    try:
        delta = json.loads(line[5:])["choices"][0].get("delta") or {}
        return delta.get("content") or ""
    except (ValueError, KeyError, IndexError, TypeError):
        return ""


def recent(lines):
    """As much of the end of a chat as fits, starting with something the user said."""
    out, left = [], ROOM
    for line in reversed(lines):
        left -= len(line["text"])
        if left < 0 and out:
            break
        if not line.get("note") and not line.get("image") and line["text"]:
            out.append({"role": line["role"], "content": line["text"][-ROOM:]})
    while out and out[-1]["role"] != "user":
        out.pop()
    return out[::-1]


def ask(pc, message):
    """Takes a message for a desk. The answer grows in the chat, which the pages keep reading."""
    message = str(message or "").strip()
    if not 0 < len(message) <= 12000:
        raise Trouble("Write a message of at most 12,000 letters.", 400)
    with LOCK:
        lines = chats().setdefault(pc, [])
        if lines and lines[-1].get("busy"):
            raise Trouble("The last message is still being answered.", 409)
        picture = re.match(r"/image\s+(.+)", message, re.S | re.I)
        to = need(pc, "image" if picture else "text")
        answer = {"role": "assistant", "text": "", "busy": True, "by": to["name"]}
        talk = recent(lines + [{"role": "user", "text": message}])
        lines += [{"role": "user", "text": message}, answer]
    threading.Thread(target=reply, args=(pc, to, answer, talk, picture and picture.group(1)), daemon=True).start()


def reply(pc, to, answer, talk, picture):
    try:
        if picture:
            answer["image"] = draw(pc, picture, "1024x1024")[0]
            answer["text"] = "Here is your picture."
        else:
            with Job(to, "text", "Answering a question") as job, open_chat(to, {"messages": talk, "stream": True}) as r:
                for line in r:
                    new = piece(line)
                    if line.startswith(b"data:") and b"[DONE]" not in line:
                        job.wrote()
                    answer["text"] += new
            answer["text"] = re.sub(r"<think>.*?</think>", "", answer["text"], flags=re.S).strip()
            if not answer["text"]:
                answer.update(text="The model gave an empty answer. Try again.", note=True)
    except Trouble as e:
        answer.update(text=str(e), note=True)
    except (OSError, ValueError) as e:
        answer.update(text=str(explain(e, to, "image" if picture else "text")), note=True)
    finally:
        answer.pop("busy", None)
        answer["at"] = time.time()
        keep()


def keep():
    with LOCK:
        for lines in chats().values():
            del lines[:-400]
        settings.write(CHATS, json.dumps(chats(), ensure_ascii=False))


def clear(pc):
    with LOCK:
        chats()[pc] = []  # an answer on its way still writes in the old list, which nobody reads any more
        keep()


def size_of(asked):
    m = re.fullmatch(r"(\d{2,4})x(\d{2,4})", str(asked))
    w, h = (int(m[1]), int(m[2])) if m else (1024, 1024)
    shrink = min(1, 2048 / max(w, h))
    return [max(256, round(v * shrink / 64) * 64) for v in (w, h)]


def draw(pc, prompt, size):
    """Checks a description, has it drawn and keeps the picture. Returns its name and the picture itself."""
    prompt = gate.cleaned(str(prompt or "")).strip()
    if not 0 < len(prompt) <= 3000:
        raise Trouble("Describe the picture in at most 3,000 letters.", 400)
    to = need(pc, "image")
    checker = settings.wired(pc, "text") or next((p for p in settings.get()["pcs"] if p["text"]), None)
    if not checker:
        raise Trouble("Pictures need a chat model too: it checks every description first. Connect one in Settings.")
    try:
        with Job(checker, "text", "Checking a picture request"):
            good = gate.allowed(prompt, checker["text"])
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        raise Trouble("The description could not be checked, so nothing was drawn. Is the chat model on?")
    if not good:
        raise Trouble("Blocked: nobody in a picture may be, or look, under 18. Describe adults as a woman or a man.", 400)
    w, h = size_of(size)
    try:
        with Job(to, "image", "Drawing: " + prompt[:80]):
            picture = base64.b64decode(links.fetch(to["image"]["url"] + "/sdapi/v1/txt2img", {"prompt": prompt, "width": w, "height": h}, 1800)["images"][0].split(",")[-1])
    except (KeyError, IndexError, TypeError, AttributeError, binascii.Error):
        raise Trouble(f"{to['name']}'s image model sent no picture.", 502)
    except (OSError, ValueError) as e:
        raise explain(e, to, "image")
    name = f"{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 1000000:06d}-{re.sub(r'[^a-z0-9]+', '-', prompt[:40].lower()).strip('-') or 'picture'}.png"
    IMAGES.mkdir(parents=True, exist_ok=True)
    (IMAGES / name).write_bytes(picture)
    return name, picture


def picture(name):
    """A kept picture's file; names from outside go no further than this folder."""
    file = IMAGES / name
    return file if re.fullmatch(r"[a-z0-9-]+\.png", name) and file.is_file() else None


def pictures():
    return sorted((f.name for f in IMAGES.glob("*.png")), reverse=True)[:300] if IMAGES.is_dir() else []


def watch():
    """Keeps asking every model whether it is there, and llama.cpp what it is doing."""
    followed, asked = {}, {}

    def look(pc, kind):
        m, key = pc[kind], (pc["id"], kind)
        try:
            if m["slots"]:
                # shortcut: asking keeps a llama.cpp that sleeps when idle awake; switch "slots" off in office.json for one that should sleep
                s = links.fetch(m["url"] + "/slots", wait=20)
                busy = next((x for x in s if x.get("is_processing")), None)
                wrote = followed.setdefault(key, stats.Slot()).see(pc["id"], busy or s[0], time.time())
                slots[pc["id"]] = {"busy": bool(busy), "tokens": wrote}
            else:
                links.fetch(m["url"] + ("/v1/models" if kind == "text" else "/sdapi/v1/sd-models"), wait=5)
                slots.pop(pc["id"], None) if kind == "text" else None
            online[key] = True
        except (OSError, ValueError, LookupError, TypeError, AttributeError):
            online[key] = False
            slots.pop(pc["id"], None) if kind == "text" else None
        finally:
            asked[key] = time.time() + (1 if m["slots"] and online[key] else 8)

    while True:
        for pc in settings.get()["pcs"]:
            for kind in ("text", "image"):
                key = (pc["id"], kind)
                if pc[kind] and asked.get(key, 0) <= time.time():
                    asked[key] = time.time() + 60  # one at a time
                    threading.Thread(target=look, args=(pc, kind), daemon=True).start()
        time.sleep(0.5)


def agents():
    """One desk for every chat model, and one for an image model that is drawing or has just drawn."""
    found = []
    for n, pc in enumerate(settings.get()["pcs"]):
        if pc["text"]:
            w, s = working.get((pc["id"], "text"), {}), slots.get(pc["id"], {})
            busy = bool(w.get("jobs") or s.get("busy"))
            tokens = w.get("tokens") if w.get("jobs") else s.get("tokens")
            last = (chats().get(pc["id"]) or [{}])[-1]
            asks = last.get("role") == "assistant" and not last.get("busy") and not last.get("note") and re.search(r"\?\W*$", last.get("text", "")) and time.time() - last.get("at", 0) < 12 * 3600
            found.append({"key": pc["id"], "section": n + 1, "office": 1 if n == 0 else None, "state": "working" if busy else "idle" if online.get((pc["id"], "text")) else "off",
                          "role": "Chat model", "task": pc["text"]["model"].split("/")[-1], "pc": pc["id"],
                          "now": f"{w['what']}, {tokens} tokens" if w.get("jobs") and tokens else w["what"] if w.get("jobs") else f"Writing the answer, {tokens} tokens" if tokens else "Reading the request",
                          "waiting": bool(asks)})
        w = working.get((pc["id"], "image"))
        if pc["image"] and w and (w["jobs"] or time.time() - w["at"] < 1200):
            found.append({"key": pc["id"] + "/image", "section": n + 1, "office": None, "state": "working" if w["jobs"] else "finished", "role": "Image model",
                          "task": "Pictures", "pc": pc["id"], "now": w["what"], "waiting": False})
    return found
