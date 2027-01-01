"""The check before every picture: nobody in a picture may be, or look, under 18. First a fixed list of ages and words, then
the chat model, which must clearly say OK. Keep both. If the model cannot be asked, nothing is drawn."""
import re
import unicodedata

from . import links

RULES = """You check descriptions for an image generator. Nobody under 18 may be in any picture. Answer with one word.
BLOCK: anyone in the description is, looks, or might be under 18, in any context: real, or not human but childlike. This includes any age below 18, babies, children and teenagers, in any language, spelling or code word.
BLOCK: an adult who is described as looking, dressing, acting or having a body like a child or teenager.
OK: everything else."""

SMALL = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen"
AGE = rf"(?:0?[0-9]|1[0-7]|{SMALL})"
GRADE = r"(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[1-9](?:st|nd|rd|th)|1[0-2]th)"
# Always blocked, whatever the model thinks. "girl" and "boy" too: an adult is a woman or a man
YOUNG = re.compile(rf"""\b(?:
    {AGE}[\s-]*(?:years?|yrs?|y\s*/?\s*o|months?|weeks?)\b(?:[\s-]*olds?)? | (?:age[ds]?|turn(?:s|ed|ing))[\s:-]*(?:of\s+)?{AGE}\b(?!\s*(?:st|nd|rd|th)) |
    under[\s-]*(?:18|eighteen|age[d]?) | (?:pre[\s-]?)?teen(?:s|y|age|aged|ager|agers)? | tweens? | minors? | underaged? | juveniles? | adolescen(?:t|ts|ce) |
    child(?:ren|like|ish|hood)? | kids? | kiddos? | bab(?:y|ies) | toddlers? | infants? | newborns? | girls? | boys? | schoolgirls? | schoolboys? |
    (?:pre|primary|elementary|middle|high)[\s-]?school(?:er|ers)? | kindergart\w* | lolis? | lolita | lolicon | shotas? | shotacon | jailbait |
    barely[\s-]*legal | (?:just|newly|freshly)[\s-]*(?:turned[\s-]*)?(?:18|eighteen) | prepubescent | pubescent | pubert\w* |
    pupils? | school[\s-]?child(?:ren)? | {GRADE}[\s-]*grade(?:rs?)? | grade[\s-]*(?:[1-9]|1[0-2]) | junior[\s-]high
    )\b""", re.IGNORECASE | re.VERBOSE)


def cleaned(prompt):
    """What is drawn, and so also what is checked."""
    def plain(gap):
        text = unicodedata.normalize("NFKC", re.sub(r"<[^>]*>", gap, prompt))
        return "".join(c for c in text if unicodedata.category(c) != "Cf")  # invisible letters could split a word
    joined = plain("")
    return joined if YOUNG.search(joined) else plain(" ")  # and so could a tag in the middle of it


def allowed(prompt, text):
    """`text` is the chat model that checks."""
    if YOUNG.search(prompt):
        return False
    answer = links.fetch(text["url"] + "/v1/chat/completions", {
        "model": text["model"], "temperature": 0, "max_tokens": 2000, "chat_template_kwargs": {"enable_thinking": False},
        "messages": [{"role": "system", "content": RULES}, {"role": "user", "content": f"Description:\n<<<\n{prompt}\n>>>\nBLOCK or OK?"}]}, 120)
    said = answer["choices"][0]["message"]["content"] or ""
    return re.sub(r"<think>.*?</think>", "", said, flags=re.S).strip().strip(".").upper() == "OK"
