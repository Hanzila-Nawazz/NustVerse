"""Find Urdu and Punjabi abuse, in Roman letters or Urdu script. The text model only knows English."""
import re
import unicodedata

# Words that are also ordinary words, names or places are left out: gand (dirt), lund (a university), sala (year).
# "chuttiyan" (holidays) has a double t, so the patterns below do not match it.
ROMAN = (
    r"b(?:h)?e?h?[ae]?n\s?(?:k[ei]\s)?cho+d\w*",
    r"m(?:a|aa|o)(?:d|th)[ae]?r\s?cho+d\w*",
    r"p[ae]h?n\s?cho+d\w*|pencho+|pehncho+",
    r"ch(?:u|oo|uu)t(?:iya|iye|iyay|ia|ya|ye|iyapa)",
    r"chud(?:ai|wa|u)\w*",
    r"hara+m(?:i|y|iyo|iyon|khor)|h(?:a)?ra+m\s?za+d\w*",
    r"ga+nd(?:u|oo|uo)",
    r"gaand",
    r"(?:ph|f)ud+(?:i|u|oo|ee)",
    r"lun\s(?:te|pe|par|tay)",
    r"(?:lawd|lavd|lorh|lor)(?:a|ay|e)\s(?:ka|ke|ki|kay|lag)|lawda|lavda",
    r"kanj[ae]?r(?:i|on|iyo|iyon)?",
    r"r[au]ndi(?:yo|yon|khana)?",
    r"bhos[ae]?d[iae]\w*|bhosri\w*|bsdk",
    r"bha[dr]w(?:a|e|ay|ey)",
    r"gashti(?:yan)?",
    r"kut+(?:a|e|ay|ey|i|iya|iye)",
    r"kam(?:ee|i)n(?:a|e|ay|ey|o|on)|kameeni",
    r"ma+\s?y+a+v(?:i|y)a+",
    r"teri\sma+\sk[ie]",
)
URDU = (
    "حرامی", "حرامیو", "حرام زادہ", "حرامزادہ", "حرامزادے", "حرامزادی", "حرام زادے", "حرام خور", "حرامخور",
    "بہن چود", "بہنچود", "بھین چود", "بھینچود", "بھنچود", "پین چود", "پینچود", "مادر چود", "مادرچود",
    "چوتیا", "چوتیے", "گانڈو", "گانڈ", "پھدی", "پھدو", "کنجر", "کنجری", "کنجرو", "رنڈی", "بھوسڑی", "بھوسڑیکے",
    "بھڑوا", "بھڑوے", "لوڑا", "لوڑے", "کتیا", "کمینہ", "کمینے", "کمینی", "کتے کمینے", "کتے کے بچے", "کتے دے پتر",
)


def plain(text: str) -> str:
    """One spelling for the same letters: lower case, no vowel marks, Urdu forms of yeh, kaf and heh."""
    text = unicodedata.normalize("NFKD", text).lower()
    text = "".join(char for char in text if not unicodedata.combining(char) and char not in "\u0640\u200c\u200d\u200e\u200f")
    text = text.translate(str.maketrans("يىكهۂةە", "ییکہہہہ"))
    return re.sub(r"\s+", " ", re.sub(r"(\w)\1{2,}", r"\1", text))


PATTERN = re.compile(
    r"(?<!\w)(?:" + "|".join((*ROMAN, *sorted((plain(word) for word in URDU), key=len, reverse=True))) + r")(?!\w)")


def is_abusive(text: str) -> bool:
    return PATTERN.search(plain(text)) is not None
