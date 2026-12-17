"""build_character_refs.py: writes character-refs.json (task-contract format 3) for every MISSING character reference of
the series "РАНГ: ПЕПЕЛ", and checks it.

    python -I production/jobs/rang-pepel/build_character_refs.py            # build + check, writes the file
    python -I production/jobs/rang-pepel/build_character_refs.py --check    # check the existing file only
    python -I production/jobs/rang-pepel/build_character_refs.py --model "<registry key>"   # pin needs.model

Standard library only. Reads (never writes) the lab: cast/cast.json, props.json, e0N/shots.json, and the repository
docs/series/rang-pepel/series.json. Identity lock texts ("blocks") are copied from those files word for word; the script
fails if a block in one file differs from the same block in another. One exception (D-034, 2026-12-18): an episode whose
shoot has started keeps the passports it was shot with, so in its shots.json only the jorn and ida blocks may differ from
today's text, and such a difference is printed as a NOTE; any other difference there (a hero, the shepherd, an age) is
still a failure. A reference whose canonical file already exists is
not a task: re-run this script after picks and the done references drop out.
Nothing here starts a generation; the tasks run later with production/dp.py (see README.md)."""
import argparse, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__)).replace("\\", "/")
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
LAB = os.environ.get("DASTOVIA_LAB", "C:/project/vyora-lab").replace("\\", "/")
EP = f"{LAB}/episodes/rang-pepel"
CAST = f"{EP}/cast"
OUT = f"{HERE}/character-refs.json"
TASKS_REL = "production/jobs/rang-pepel/character-refs.json"
VENV_PY = f"{LAB}/comfyui/.venv/Scripts/python.exe"
SEEDS = [41, 42, 43, 44]            # new seed range: no earlier try of this cast used 41-44
SEED_FILE = f"{HERE}/seeds.json"    # optional {"<task id>": [4 new seeds]} for a task a person rejected
PROFILE = "local-free"
KLEIN_ID = "black-forest-labs/FLUX.2-klein-4b-fp8"   # providerModelId of the model of every locked reference
WF_DIR = f"{HERE}/workflows"            # one ComfyUI API workflow per image task (written by this script)
WF_REL = "production/jobs/rang-pepel/workflows"
HERE_REL = "production/jobs/rang-pepel"
STAGE_ID = "rang-pepel/cast/refs/comfy-inputs"
COMFY_INPUT = f"{LAB}/comfyui/input"
SKILL_REFS = "production/skills/character-references.md"
SKILL_CAST = "production/skills/casting.md"
SKILL_QC = "production/skills/identity-qc.md"
# Measured in cast/cast.json "how_to_shoot_a_frame.seconds_per_still" (FLUX.2 klein 4B fp8, 4 steps, this laptop).
MEASURED = {(0, 1088, 1440): 7, (2, 1088, 1920): 19, (3, 1088, 1920): 32}
MEASURED_1REF = 13                  # "1 reference" (size not recorded there)


def rd(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def pinned_key():
    """The exact registry key of FLUX.2 klein 4B fp8 (status pinned), read from production/models/registry.json,
    and a check that the local-free profile routes image.t2i and image.edit to it and nothing else."""
    reg = rd(f"{REPO}/production/models/registry.json")
    keys = [m["key"] for m in reg["models"] if m.get("providerModelId") == KLEIN_ID and m.get("status") == "pinned"]
    if len(keys) != 1:
        raise SystemExit(f"registry: expected one pinned entry with providerModelId {KLEIN_ID}, found {keys}")
    prof = rd(f"{REPO}/production/models/profiles.json")["profiles"][PROFILE]
    for task in ("image.t2i", "image.edit"):
        if prof.get(task) != keys:
            raise SystemExit(f"profiles: {PROFILE} {task} is {prof.get(task)}, expected exactly {keys}")
    return keys[0]


SHOT_DIRS = ("keys", "clips", "lips", "selects", "finished")
SHOT_MAY_DIFFER = ("jorn", "ida")   # the only passports D-034 changed after e01 was shot


def shoot_started(e):
    """An episode whose shoot has begun (keys, clips, lips, selects or finished holds a file) is a record of what was shot.
    Its shots.json keeps the passports it was shot with: a jorn or ida block that differs from today's text is a NOTE
    (D-034, 2026-12-18: e01 was shot before Jorn's passport was corrected to his locked picture and before the Gold rank
    insignia joined Jorn's and Ida's passports); any other difference is still a failure."""
    d = f"{EP}/{e}"
    return any(os.path.isdir(f"{d}/{k}") and os.listdir(f"{d}/{k}") for k in SHOT_DIRS)


def load_locks():
    """Every identity lock text, word for word, with cross-file equality checks.
    Returns (locks, cast.json, notes); notes name the jorn and ida passports a shot episode keeps that differ from today's
    text (SHOT_MAY_DIFFER); any other difference fails."""
    series = rd(f"{REPO}/docs/series/rang-pepel/series.json")
    cast = rd(f"{CAST}/cast.json")
    props = rd(f"{EP}/props.json")
    shots = {e: rd(f"{EP}/{e}/shots.json") for e in ("e01", "e02", "e03")}
    hero = {h["id"]: h for h in cast["heroes"]}
    L = {}
    for c in series["cast"]:
        i = c["id"]
        assert c["block"] == hero[i]["block"], f"{i}: block differs between series.json and cast.json"
        L[i] = dict(id=i, name_ru=c["nameRu"], age=c["age"], block=c["block"], marks=hero[i]["marks_sentence"],
                    side=hero[i]["marks_side"], wardrobe=hero[i]["wardrobe"])
    # Supporting cast (series.json supportingCast, written by build.mjs): no cast.json entry; props.json holds the portrait prompt.
    for c in series.get("supportingCast", []):
        i = c["id"]
        assert i not in L, f"{i}: in both cast and supportingCast of series.json"
        assert c["portraitPrompt"] == props["pictures"][f"{i}/front"], f"{i}: portraitPrompt differs between series.json and props.json"
        L[i] = dict(id=i, name_ru=c["nameRu"], age=c["age"], block=c["block"], marks=None, side=None, wardrobe=None)
    notes = []
    order = [e for e in shots if not shoot_started(e)] + [e for e in shots if shoot_started(e)]
    for e in order:
        shot = shoot_started(e)
        for c in shots[e]["cast"]:
            blk = c["look"] + ", " + c["wardrobe"]
            if c["id"] in L:
                if L[c["id"]]["block"] != blk:
                    assert shot, f"{c['id']}: block in {e}/shots.json differs"
                    assert c["id"] in SHOT_MAY_DIFFER, (f"{c['id']}: block in {e}/shots.json differs; a shot episode may keep an older "
                                                        f"passport only for {', '.join(SHOT_MAY_DIFFER)} (D-034)")
                    notes.append(f"{e} is shot: {e}/shots.json keeps the {c['id']} passport it was shot with (allowed for "
                                 f"{', '.join(SHOT_MAY_DIFFER)} only, D-034)")
                assert L[c["id"]]["age"] == c["age"], f"{c['id']}: age in {e}/shots.json differs"
            else:
                L[c["id"]] = dict(id=c["id"], name_ru=c["nameRu"], age=c["age"], block=blk, marks=None, side=None, wardrobe=None)
    for i in ("jorn", "ida", "shepherd"):
        assert L[i]["block"] in props["pictures"][f"{i}/front"], f"{i}: block not verbatim in props.json"
    L["shepherd"]["front_prompt"] = props["pictures"]["shepherd/front"]
    for i, v in L.items():
        assert v["age"] >= 18, f"{i} is not an adult"
    return L, cast, notes


HEAD_TAIL = ("Head and shoulders only, hands outside the frame, nothing glowing and no badge on the clothes. Seamless light "
             "grey studio background, large soft light, low contrast, the whole head inside the frame, 85mm lens, natural "
             "unretouched skin with visible pores, photorealistic film casting photograph, no text.")
HEAD_TAIL_MIRA = HEAD_TAIL.replace("nothing glowing and no badge on the clothes", "only the silver leaf brooch on the chest")
HEAD_TAIL_GUEST = HEAD_TAIL.replace("nothing glowing and no badge on the clothes", "the clothes exactly as in image 1")
FULL_TAIL = ("Natural adult proportions, the head is one eighth of the height. Hand-made fantasy costume, no modern clothes. "
             "Seamless light grey studio background and floor, large soft light, 50mm lens, photorealistic, no text.")
MACRO_TAIL = "Large soft studio light, shallow depth of field, macro lens, real material texture, photorealistic, no text."
EMO = "The emotion is strong and real, like a great film actor in the most important scene, not a pose."
# Costume sentences of the locked full_body.png prompts (cast/cast.json), word for word.
COSTUME = {
    "aren": "The knee-long worn charcoal wool tunic has a torn collar and frayed sleeves, held by a wide cracked leather belt, coarse dark grey trousers tucked into old soft knee-high leather boots wrapped with straps, ash on the knees and on the hands.",
    "mira": "The fitted emerald green velvet coat is closed with small silver buttons and falls in a wide flared skirt down to the middle of the calf, tall dark brown laced leather boots under it.",
    "gast": "The immaculate white coat is a ceremonial robe that sweeps the floor all around him and hides his shoes, rich gold embroidery runs down the front edges, the hem and the cuffs, one ceremonial gold chain of flat square plates exactly as in image 1, no star and no badge on the chest.",
}
SAME = {"m": "The same man as in image 1, exactly the same face, bone structure, hair and clothes.",
        "w": "The same woman as in image 1, exactly the same face, bone structure, hair and clothes."}
SAME_JORN = "The same man as in image 1, exactly the same face, bone structure, shaved head, beard, braids and clothes."
SIDE_FRONT = {  # where the marks are when the face is towards the camera (cast.json marks_side; picture sides, never anatomy)
    "aren": "The silver streak and the pale crescent scar on the jaw are both on the left side of the picture, exactly as in image 1. The scar is old, pale and healed, the same colour as the skin or lighter, no red and no blood.",
    "mira": "The small mole under the eye is on the right side of the picture, exactly as in image 1.",
    "gast": "The thin pale scar through the eyebrow is on the right side of the picture, exactly as in image 1. His eyes are natural ice-blue and do not glow.",
}
CHECK_HANDS = "count the fingers: four fingers and one thumb, the thumb folded, no extra knuckles"
SFACE_PY = f"{LAB}/repos/lipsync-env/.venv/Scripts/python.exe"   # has OpenCV with SFace (the ComfyUI venv has no cv2)
SFACE_HEROES = ("aren", "mira", "gast", "jorn", "ida")              # the characters cast/scripts/qc.py measures (2026-12-18)
SFACE_SKIP = ("ring", "chain", "brooch", "hand_fist", "hand_mark", "fan")   # views without a face
SFACE = ("Before picking, measure the candidates against front.png: \"{py} {cast}/scripts/qc.py tries s4[1-4]\" "
         "(SFace cosine, same person above 0.363; it reads cast/_tries, aren/mira/gast/jorn/ida).")


def secs(nrefs, w, h):
    if (nrefs, w, h) in MEASURED:
        return MEASURED[(nrefs, w, h)], "measured (cast.json seconds_per_still)"
    if nrefs == 1:
        return MEASURED_1REF, "measured for 1 reference (cast.json seconds_per_still; size not recorded)"
    return None, "not measured for this size and number of references"


def specs(L):
    """(hero, view, kind, w, h, refs relative to cast/, prompt, what the human checks, shots that will use it, pickTo or None)."""
    A, M, G, J, I = (L[k]["block"] for k in ("aren", "mira", "gast", "jorn", "ida"))
    S = []
    add = lambda *a: S.append(a)
    expr = lambda sex, text: f"Change only the facial expression of the {'man' if sex == 'm' else 'woman'} in image 1, strongly: {text}. {EMO}"

    # ---------------- Aren Tal, 29 ----------------
    add("aren", "hair_back", "image.edit", 1088, 1440, ["aren/front.png", "aren/three_quarter.png"],
        f"{SAME['m']} Hair reference from behind: rear three-quarter view, he has turned his back half to the camera and his face away towards the right edge of the picture, so only the line of the cheek and jaw shows. The back and the side of the head fill the upper half of the picture: the messy chin-length black hair, its length at the nape and its texture clearly visible. The narrow silver streak at the temple and the pale crescent scar on the jaw are on the right side of the picture, the scar old, pale and healed. {A}. {HEAD_TAIL}",
        "hair length and texture match front.png; the silver streak is ONE narrow streak at the temple; nothing on the back of the head that is not in front.png", ["e02 s05a (wide, from above)", "every shot from behind"])
    add("aren", "wardrobe_back", "image.edit", 1088, 1920, ["aren/full_body.png", "aren/front.png"],
        f"{SAME['m']} Full-length costume photograph from behind for a dark fantasy film, from the top of the head to the shoes, space above the head and below the shoes, standing with his back to the camera, arms relaxed at the sides, head straight. {A}. {COSTUME['aren']} {FULL_TAIL}",
        "the same tunic, belt, trousers and boots as full_body.png, seen from behind; torn and frayed, never clean or new; no cloak", ["e02 s05a, s06a", "every shot from behind"])
    add("aren", "wardrobe_cloak", "image.edit", 1088, 1920, ["aren/full_body.png", "aren/front.png"],
        f"{SAME['m']} Full-length costume photograph for a dark fantasy film, from the top of the head to the shoes, space above the head and below the shoes, standing, facing the camera, arms relaxed at the sides. {SIDE_FRONT['aren']} {A}. Over his shoulders lies a long plain white wool cloak. {COSTUME['aren']} {FULL_TAIL}",
        "the memory costume of episode 3: the SAME tunic, ring and boots under one long plain white wool cloak; no hood, no clasp jewellery, nothing else added", ["e03 s04a, s05b, s06b (memory on the snow)"])
    add("aren", "ring", "image.edit", 1088, 1920, ["aren/front.png"],
        f"Extreme close-up, macro lens: the cracked iron ring of the man in image 1 hanging on its brown leather cord on his chest, exactly the same ring, cord and knot as in image 1, against the coarse charcoal wool of the torn collar. The old iron ring is dull and dark with fine cracks across it, the leather cord worn and knotted. Only the ring, the cord, the collar and the skin of the chest fill the picture, no face. {A}. {MACRO_TAIL}",
        "the ring is the ring of front.png: plain dull iron, cracked, on a brown leather cord with the same knot; no gems, no shine like silver; no face in the picture", ["every close-up of the chest"])
    add("aren", "detail_skin_fabric", "image.edit", 1088, 1440, ["aren/three_quarter.png", "aren/front.png"],
        f"Extreme close-up of the face of the man in image 1, exactly the same face and skin as in images 1 and 2, turned towards the right edge of the picture as in image 1, so the cheek with the silver streak and the jaw with the pale crescent scar fill the picture: the old healed pale crescent scar, light stubble, pores and fine lines of the skin, a few hairs of the narrow silver streak at the temple, and at the lower edge the coarse charcoal wool weave of the torn collar and the brown leather cord. The scar is old, pale and healed, the same colour as the skin or lighter, no red and no blood. {A}. {MACRO_TAIL}",
        "scar: ONE pale healed crescent on the jaw, never red, never a cut; stubble and pores real, no plastic skin; real wool weave", ["every close-up (skin and fabric reference)"])
    add("aren", "pain", "image.edit", 1088, 1440, ["aren/front.png"],
        f"{expr('m', 'sharp physical pain that he tries to swallow: brows pulled together and up, eyes squeezed half shut and wet, deep lines between the brows, teeth clenched behind parted lips, sweat on the skin, the neck muscles tight')} {SAME['m']} {SIDE_FRONT['aren']} {A}. {HEAD_TAIL}",
        "pain, not rage: brows up in the middle; teeth: one natural row, no extra teeth; scar pale and on the left side of the picture", ["e02 s12b", "e03 s01b"])
    add("aren", "tears", "image.edit", 1088, 1440, ["aren/front.png"],
        f"{expr('m', 'happiness and horror at once, he has just understood something: eyes wide open and filling with tears that have not fallen yet, brows lifted in the middle, lips closed and trembling, the breath held')} {SAME['m']} {SIDE_FRONT['aren']} {A}. {HEAD_TAIL}",
        "tears stand in the eyes, lips closed; eyes not distorted, both irises the same storm grey", ["e03 s12c"])

    # ---------------- Mira Lann, 28 ----------------
    add("mira", "hair_back", "image.edit", 1088, 1440, ["mira/front.png", "mira/three_quarter.png"],
        f"{SAME['w']} Hair reference from behind: rear three-quarter view, she has turned her back half to the camera and her face away towards the left edge of the picture, so only the line of the cheek shows. The back and the side of the head fill the upper half of the picture: the thick natural black curls pinned up, how they are pinned at the back of the head, and the two loose strands, clearly visible. {M}. {HEAD_TAIL_MIRA}",
        "the same curls and the same pinning as front.png; exactly TWO loose strands; no hair ornaments that front.png does not have", ["e02 s12a (curls hanging forward)", "every shot from behind"])
    add("mira", "wardrobe_back", "image.edit", 1088, 1920, ["mira/full_body.png", "mira/front.png"],
        f"{SAME['w']} Full-length costume photograph from behind for a dark fantasy film, from the top of the head to the shoes, space above the head and below the shoes, standing with her back to the camera, arms relaxed at the sides, head straight. {M}. {COSTUME['mira']} {FULL_TAIL}",
        "the same emerald velvet coat, flared skirt to mid-calf and laced boots as full_body.png, seen from behind", ["e03 s08b and every shot from behind"])
    add("mira", "brooch", "image.edit", 1088, 1920, ["mira/hand_mark.png", "mira/front.png"],
        f"Macro photograph of one silver brooch for a dark fantasy film, pinned to emerald green velvet: ONE single silver leaf with fine engraved veins, the same leaf shape and the same veins as the softly glowing silver leaf-shaped mark on the back of the hand in image 1, the same silver metal and finish as the brooch in image 2, no stones, no other leaves, the leaf as long as a thumb, the velvet pile visible around it. Only the brooch on the velvet, no hand, no face. {MACRO_TAIL}",
        "DECISION FIRST (CHARACTER_BIBLE.md, open decision 1): the locked front.png shows a brooch of FOUR leaves with small stones; episode 3 asks for ONE leaf matching the hand mark. Pick a candidate only if the founder chose one leaf; otherwise reject all and crop the four-leaf brooch from front.png instead. One design for the whole series", ["e03 s02a, s12a, s12b"], f"{EP}/props/brooch.png")
    add("mira", "hand_fist", "image.edit", 1088, 1920, ["mira/hand_mark.png"],
        "Extreme close-up: the right hand of the woman in image 1 closed in a fist, the back of the hand and the four knuckles face the camera, the thumb is folded over the fingers. The same hand, the same deep brown skin, the same size and shape as in image 1, but the back of the hand is bare: no mark, no glow, no light. Around the wrist the edge of a heavy dark wool hood and cloak instead of the velvet sleeve. Dark background, natural skin, knuckles and veins visible, macro lens, photorealistic film still, no text, no face.",
        f"the bare right fist of the young Mira of the memory: NO mark, the same skin tone as hand_mark.png, an adult hand; {CHECK_HANDS}. Deliberately without Mira's passport (episode 3 rule: her face and green velvet must not appear)", ["e03 s05a, s11b"])
    add("mira", "detail_skin_fabric", "image.edit", 1088, 1440, ["mira/three_quarter.png", "mira/front.png"],
        f"Extreme close-up of the face of the woman in image 1, exactly the same face and skin as in images 1 and 2, turned towards the left edge of the picture as in image 1, so the cheek with the small mole under the eye fills the picture: the mole, the deep brown skin with its pores and fine texture, a loose black curl against the cheek, and at the lower edge the emerald green velvet of the high collar with its pile and sheen. {M}. {MACRO_TAIL}",
        "ONE small mole under the eye, nothing else on the skin; real velvet pile; skin tone the same as front.png, not lighter", ["every close-up (skin and fabric reference)"])
    add("mira", "tender", "image.edit", 1088, 1440, ["mira/front.png"],
        f"{expr('w', 'warm, tired tenderness while she scolds someone she loves: brows drawn together with effort, wet eyes, the corners of the mouth lifting into a small reluctant smile, lips slightly parted as if about to speak')} {SAME['w']} {SIDE_FRONT['mira']} {M}. {HEAD_TAIL_MIRA}",
        "warmth and effort together, not a beauty smile; mole on the right side of the picture; teeth, if seen, one natural row", ["e02 s12a"])

    # ---------------- Severin Gast, 52 ----------------
    add("gast", "hair_back", "image.edit", 1088, 1440, ["gast/front.png", "gast/three_quarter.png"],
        f"{SAME['m']} Hair reference from behind: rear three-quarter view, he has turned his back half to the camera and his face away towards the left edge of the picture, so only the line of the cheek and beard shows. The back and the side of the head fill the upper half of the picture: the slicked-back silver-white hair, how it lies at the back of the head and the nape, above the stiff high collar. {G}. {HEAD_TAIL}",
        "every hair slicked back, silver-white, no ponytail or braid that front.png does not show; collar stiff and high", ["e02 s11c (seated, from behind the guards)", "every shot from behind"])
    add("gast", "wardrobe_back", "image.edit", 1088, 1920, ["gast/full_body.png", "gast/front.png"],
        f"{SAME['m']} Full-length costume photograph from behind for a dark fantasy film, from the top of the head to the floor, space above the head and below the hem, standing with his back to the camera, arms relaxed at the sides, head straight. {G}. {COSTUME['gast']} {FULL_TAIL}",
        "the same floor-length white robe and gold embroidery as full_body.png, seen from behind; NO star on the back or chest; the chain of office only in front", ["every shot from behind"])
    add("gast", "chain", "image.edit", 1088, 1920, ["gast/front.png"],
        f"Extreme close-up, macro lens: the chain of office on the chest of the man in image 1, exactly the same chain as in image 1: one chain of flat engraved square gold plates joined edge to edge, lying on the white coat with its gold embroidery. Not a jewellery chain, no star on the chest. Only the chain, the plates and the white fabric with its embroidery fill the picture, no face, no hands. {G}. {MACRO_TAIL}",
        "ONE chain of flat engraved SQUARE plates as in front.png, not links; no star on the chest; real gold and embroidery thread texture", ["every close-up of the chest"])
    add("gast", "detail_skin_fabric", "image.edit", 1088, 1440, ["gast/three_quarter.png", "gast/front.png"],
        f"Extreme close-up of the face of the man in image 1, exactly the same face and skin as in images 1 and 2, turned towards the left edge of the picture as in image 1, so the side of the face with the scarred eyebrow fills the picture: the thin old pale scar cutting through the eyebrow, the very pale skin with fine lines and pores, the natural ice-blue eye that does not glow, and at the lower edge the stiff high collar with its gold embroidery stitch by stitch. The scar is old, pale and healed, no red and no blood. {G}. {MACRO_TAIL}",
        "scar: ONE thin vertical pale line through the eyebrow, never red; the eye natural ice-blue, NOT glowing; real embroidery", ["every close-up (skin and fabric reference)"])
    add("gast", "polite_smile", "image.edit", 1088, 1440, ["gast/front.png"],
        f"{expr('m', 'a polite, perfectly calm smile with cold eyes: lips closed, the corners of the mouth lifted evenly, the cheeks barely moving, the ice-blue eyes cold and attentive, not amused, the head very slightly tilted')} {SAME['m']} {SIDE_FRONT['gast']} {G}. {HEAD_TAIL}",
        "his signature: polite mouth, cold eyes; lips closed; eyes natural ice-blue and NOT glowing; scar on the right side of the picture", ["e01 s04a", "e02 s03b, s11c"])

    # ---------------- Jorn Held, 38 (front.png only today) ----------------
    jt = "the face, shaved head, beard, braids, leather coat and shoulder plates exactly as front.png (including the gold shield badge on the sleeve, the Gold rank insignia of the passport, as shot in e01: D-034)"
    add("jorn", "three_quarter", "image.edit", 1088, 1440, ["jorn/front.png"],
        f"{SAME_JORN} Three-quarter view: head and shoulders turned about 45 degrees towards the left side of the picture, eyes looking the same way, neutral expression, mouth closed. {J}. {HEAD_TAIL_GUEST}",
        jt + "; turned towards the left edge of the picture, as he looks in every shot", ["e01 s02b, s08a", "e02 s04a, s07a, s09b", "e03 s10a"])
    add("jorn", "profile", "image.edit", 1088, 1440, ["jorn/front.png"],
        f"{SAME_JORN} Strict 90-degree side profile: the whole head and body are turned sideways and he looks at the left edge of the picture, only one eye is visible, forehead, nose, lips and chin make one clean outline against the background. {J}. {HEAD_TAIL_GUEST}",
        jt + "; the braids seen from the side hang as in front.png", ["e01 s02a (from the side)"])
    add("jorn", "full_body", "image.edit", 1088, 1920, ["jorn/front.png"],
        f"{SAME_JORN} Full-length costume photograph for a dark fantasy film, from the top of the head to the boots, space above the head and below the boots, standing, facing the camera, arms relaxed at the sides. {J}. The long dark crimson leather coat with its tails, the bronze shoulder plates and the wide brown belt exactly as in image 1, heavy leather boots. Natural adult proportions of a huge, broad-shouldered man. Hand-made fantasy costume, no modern clothes. Seamless light grey studio background and floor, large soft light, 50mm lens, photorealistic, no text.",
        jt + "; the coat has tails (e02 s06a); huge but natural proportions, not a cartoon giant; " + CHECK_HANDS, ["e02 s05a, s06a, s08a (wide and action)"])
    add("jorn", "hand_mark", "image.edit", 1088, 1440, ["jorn/front.png"],
        f"Extreme close-up: the right hand of the man from image 1 closed in a fist, raised in front of a dark background, the back of the hand and the four knuckles face the camera, the thumb is folded and hidden behind the fingers. In the centre of the back of the hand there is a golden shield-shaped mark the size of a coin, glowing with golden light. The sleeve of image 1 ends at the wrist, the same ruddy freckled skin. {J}. Natural skin, knuckles and veins visible, macro lens, photorealistic film still, no text, no face.",
        "the rank mark ON THE BACK OF THE RIGHT HAND (the passport), shield-shaped, gold; " + CHECK_HANDS, ["e01 s02a (palm on the Crystal)", "e01 s10c (the glow dies)", "e02 s04b, s10a"])
    add("jorn", "hair_beard", "image.edit", 1088, 1440, ["jorn/front.png"],
        f"{SAME_JORN} Hair and beard reference: rear three-quarter view, he has turned his back half to the camera and his face away towards the left edge of the picture: the shaved head, the copper-red beard seen past the cheek and the braids hanging over the shoulder exactly as in image 1, their length, thickness and how they are tied clearly visible. {J}. {HEAD_TAIL_GUEST}",
        "two long thin braids at the sides of the beard, as in front.png, the e01 keyframes and the passport (D-034)", ["every shot from behind or the side"])
    add("jorn", "wardrobe_back", "image.edit", 1088, 1920, ["jorn/front.png"],
        f"{SAME_JORN} Full-length costume photograph from behind for a dark fantasy film, from the top of the head to the boots, space above the head and below the boots, standing with his back to the camera, arms relaxed at the sides. {J}. The long dark crimson leather coat with its tails, the bronze shoulder plates and the wide brown belt exactly as in image 1, heavy leather boots. Natural adult proportions of a huge, broad-shouldered man. Hand-made fantasy costume, no modern clothes. Seamless light grey studio background and floor, large soft light, 50mm lens, photorealistic, no text.",
        jt, ["e02 s06a (coat tails)", "every shot from behind"])
    add("jorn", "detail_skin_fabric", "image.edit", 1088, 1440, ["jorn/front.png"],
        f"Extreme close-up of the face of the man in image 1, exactly the same face and skin: the ruddy freckled skin with its pores, the copper-red beard hair by hair, one braid with its tie, the ear, and at the lower edge the dark crimson leather of the coat with the edge of a bronze shoulder plate, its scratches and rivets. {J}. {MACRO_TAIL}",
        "freckles and pores real, beard hair by hair; the ear whole, as in front.png (D-034: no notch)", ["every close-up (skin and fabric reference)"])
    for view, text, what, used in (
            ("roar", "a roar of triumph thrown to the stands: head thrown back a little, mouth wide open, teeth visible, eyes narrowed, the beard lifted by the open jaw, veins standing out on the neck", "teeth one natural row; the beard and braids unchanged", ["e01 s02a", "e02 s07a, s08a"]),
            ("drained", "drained and stunned, he has just understood that he was spared: face wet with sweat, mouth closed, eyes wide and looking up, brows lifted, all the anger gone", "lips closed; eyes not distorted", ["e02 s10a"]),
            ("remorse", "shame and remorse: head slightly bowed, wet eyes looking just past the lens, lips pressed together, the jaw trembling", "lips closed, wet eyes", ["e03 s10a"])):
        add("jorn", view, "image.edit", 1088, 1440, ["jorn/front.png"],
            f"{expr('m', text)} {SAME_JORN} {J}. {HEAD_TAIL_GUEST}", jt + "; " + what, used)

    # ---------------- Ida Velm, 61 (front.png only today) ----------------
    it = "the face, white bun with two black lacquer pins, plum silk robe and black sash exactly as front.png (including the gold shield badge on the sleeve, the Gold rank insignia of the passport, as shot in e01: D-034)"
    add("ida", "three_quarter", "image.edit", 1088, 1440, ["ida/front.png"],
        f"{SAME['w']} Three-quarter view: head and shoulders turned about 45 degrees towards the left side of the picture, eyes looking the same way, neutral expression, mouth closed. {I}. {HEAD_TAIL_GUEST}",
        it + "; turned towards the left edge of the picture, as she looks in every shot", ["e01 s06a, s10a", "e02 s02a, s11a"])
    add("ida", "profile", "image.edit", 1088, 1440, ["ida/front.png"],
        f"{SAME['w']} Strict 90-degree side profile: the whole head and body are turned sideways and she looks at the left edge of the picture, only one eye is visible, forehead, nose, lips and chin make one clean outline against the background. {I}. {HEAD_TAIL_GUEST}",
        it, ["side shots in the stands"])
    add("ida", "full_body", "image.edit", 1088, 1920, ["ida/front.png"],
        f"{SAME['w']} Full-length costume photograph for a dark fantasy film, from the top of the head to the feet, space above the head and below the feet, standing, facing the camera, arms relaxed at the sides. {I}. The plum purple silk robe with wide sleeves and the black sash exactly as in image 1. Natural adult proportions, the head is one eighth of the height. Hand-made fantasy costume, no modern clothes. Seamless light grey studio background and floor, large soft light, 50mm lens, photorealistic, no text.",
        it + "; a 61-year-old woman's natural posture; " + CHECK_HANDS, ["e02 s11a (half risen in the stands)"])
    add("ida", "hand_mark", "image.edit", 1088, 1440, ["ida/front.png"],
        f"Extreme close-up: the right hand of the woman from image 1 closed in a fist, raised in front of a dark background, the back of the hand and the four knuckles face the camera, the thumb is folded and hidden behind the fingers. In the centre of the back of the hand there is a golden shield-shaped mark the size of a coin, glowing with golden light. The wide silk sleeve of image 1 ends at the wrist, the same light golden skin with fine wrinkles of age. {I}. Natural skin, knuckles and veins visible, macro lens, photorealistic film still, no text, no face.",
        "the rank mark ON THE BACK OF THE RIGHT HAND (the passport); an old hand that matches a 61-year-old face; " + CHECK_HANDS, ["e02 s02a (the glow under the frame)"])
    add("ida", "fan", "image.edit", 1088, 1920, ["ida/front.png"],
        f"Macro photograph of an open black lacquer fan lying on plum purple silk: the thin black lacquered ribs, the black folded leaf with a soft lacquer shine, the rivet at the base, the fan open in a half circle. It belongs to the woman in image 1 and matches her plum purple silk robe and black sash. Only the fan on the silk, no hand, no face. {I}. {MACRO_TAIL}",
        "ONE open black lacquer fan, the same design as in the chosen e01 keyframes s06a_s2 and s10a; no painted pictures or text on the leaf", ["e01 s06a, s10a", "e02 s11a (closed fan pressed to the chest)"])
    add("ida", "hair_back", "image.edit", 1088, 1440, ["ida/front.png"],
        f"{SAME['w']} Hair reference from behind: rear three-quarter view, she has turned her back half to the camera and her face away towards the left edge of the picture: the smooth snow-white hair drawn up into a high bun, the two black lacquer pins through the bun exactly as in image 1, how the hair lies at the nape, clearly visible. {I}. {HEAD_TAIL_GUEST}",
        "TWO black lacquer pins with round black ends exactly as front.png; smooth snow-white hair, no loose strands", ["every shot from behind"])
    add("ida", "wardrobe_back", "image.edit", 1088, 1920, ["ida/front.png"],
        f"{SAME['w']} Full-length costume photograph from behind for a dark fantasy film, from the top of the head to the feet, space above the head and below the feet, standing with her back to the camera, arms relaxed at the sides. {I}. The plum purple silk robe with wide sleeves and the black sash exactly as in image 1. Natural adult proportions, the head is one eighth of the height. Hand-made fantasy costume, no modern clothes. Seamless light grey studio background and floor, large soft light, 50mm lens, photorealistic, no text.",
        it, ["every shot from behind"])
    add("ida", "detail_skin_fabric", "image.edit", 1088, 1440, ["ida/front.png"],
        f"Extreme close-up of the face of the woman in image 1, exactly the same face and skin: the fine wrinkles around the narrow dark brown eye and the thin arched eyebrow, the light golden skin with its pores, a few snow-white hairs at the temple, and at the lower edge the plum purple silk of the robe with its sheen and the edge of the black sash. {I}. {MACRO_TAIL}",
        "real wrinkles and pores, no smoothing; the eye natural; real silk sheen", ["every close-up (skin and fabric reference)"])
    for view, text, what, used in (
            ("disgust_laugh", "spiteful amusement and disgust: narrow eyes creased with laughter, the nose wrinkled, lips pressed into a thin smile, chin raised", "spite, not warmth; lips closed", ["e01 s06a"]),
            ("fear", "fear: lips pressed together, eyes wide and looking down, brows lifted and drawn together, the face gone pale", "lips pressed, eyes not distorted", ["e02 s02a"]),
            ("wet_eyes", "shame and awe: wet shining eyes, the last of a laugh dying on her lips, brows lifted, mouth softly closed", "wet eyes, mouth closed", ["e01 s10a", "e02 s11a"])):
        add("ida", view, "image.edit", 1088, 1440, ["ida/front.png"],
            f"{expr('w', text)} {SAME['w']} {I}. {HEAD_TAIL_GUEST}", it + "; " + what, used)

    # ---------------- The old shepherd, 78 (minor role: canonical face only) ----------------
    add("shepherd", "front", "image.t2i", 1088, 1440, [], L["shepherd"]["front_prompt"],
        "casting of a minor role: pick the face that reads as 78, weathered, warm and believable, not a stock wizard; it must not resemble any real person; the beard long and white", ["e03 s04b"])
    return S


def comfy_name(ref_path):
    """The name the lab's comfy_client.upload() gives a reference in ComfyUI's input folder."""
    return "kit_" + os.path.basename(os.path.dirname(ref_path)) + "_" + os.path.basename(ref_path)


def workflow(prompt, refs, w, h, hero, view, seeds):
    """API-format graph of cast/scripts/stills.py batch(), klein branch, for one prompt and the 4 seeds.
    SaveImage nodes are s0..s3 so the runner's ComfyUI provider (sorted by node id) maps them to seeds 41..44."""
    g = {}
    add = lambda n, c, **kw: g.__setitem__(n, {"class_type": c, "inputs": kw})
    add("te", "CLIPLoader", clip_name="qwen_3_4b_fp8_mixed.safetensors", type="flux2", device="default")
    add("unet", "UNETLoader", unet_name="flux-2-klein-4b-fp8.safetensors", weight_dtype="default")
    add("vae", "VAELoader", vae_name="flux2-vae.safetensors")
    add("pos", "CLIPTextEncode", clip=["te", 0], text=prompt)
    cond = ["pos", 0]
    for k, r in enumerate(refs):
        add(f"r{k}i", "LoadImage", image=comfy_name(r))
        add(f"r{k}s", "ImageScaleToTotalPixels", image=[f"r{k}i", 0], upscale_method="lanczos", megapixels=1.0, resolution_steps=16)
        add(f"r{k}e", "VAEEncode", pixels=[f"r{k}s", 0], vae=["vae", 0])
        add(f"rl{k}", "ReferenceLatent", conditioning=cond, latent=[f"r{k}e", 0])
        cond = [f"rl{k}", 0]
    add("gd", "CFGGuider", model=["unet", 0], positive=cond, negative=["pos", 0], cfg=1.0)
    add("sa", "KSamplerSelect", sampler_name="euler")
    add("sc", "Flux2Scheduler", steps=4, width=w, height=h)
    add("la", "EmptyFlux2LatentImage", width=w, height=h, batch_size=1)
    for j, seed in enumerate(seeds):
        add(f"no{j}", "RandomNoise", noise_seed=seed)
        add(f"ks{j}", "SamplerCustomAdvanced", noise=[f"no{j}", 0], guider=["gd", 0], sampler=["sa", 0], sigmas=["sc", 0], latent_image=["la", 0])
        add(f"de{j}", "VAEDecode", samples=[f"ks{j}", 0], vae=["vae", 0])
        add(f"s{j}", "SaveImage", images=[f"de{j}", 0], filename_prefix=f"dastovia/rang-pepel/{hero}_{view}_s{seed}")
    return g


DECISION_ID = "rang-pepel/cast/decision/{}"
# view -> (decision number, what it decides): the job waits for the founder's choice (CHARACTER_BIBLE.md section 7)
DECISION_GATES = {"brooch": ("1", "Mira's brooch: four leaves (locked front.png) or one leaf (e03 script)")}


def decision_task(num, title):
    out = f"{CAST}/_review/decision-{num}.json"
    return {
        "id": DECISION_ID.format(num), "project": "rang-pepel", "kind": "prep", "skill": SKILL_REFS, "needs": None,
        "inputs": {"files": {}, "params": {"command": ["python", "-I", f"{HERE_REL}/decision_gate.py", num, out],
                                           "decision": num, "title": title,
                                           "note": "writes the question only; the human check is the founder's answer"}},
        "outputs": [out],
        "accept": [{"check": "exists"},
                   {"check": "human", "what": (f"FOUNDER DECISION {num} ({title}), CHARACTER_BIBLE.md section 7. "
                                               f"Approve only if the founder chose the option that needs new candidates "
                                               f"(one leaf): python production/dp.py approve {TASKS_REL} {DECISION_ID.format(num)} --by <name>. "
                                               f"Otherwise reject it (four leaves stay; crop the brooch from front.png by hand): "
                                               f"the dependent job then never runs.")}],
        "budgetUsd": 0, "gpu": False, "dependsOn": [],
    }


def build(L, model):
    os.makedirs(WF_DIR, exist_ok=True)
    workflows = {}
    override = rd(SEED_FILE) if os.path.exists(SEED_FILE) else {}
    S = specs(L)
    tasks, skipped, by_hero = [], [], {}
    for hero, view, kind, w, h, refs, prompt, what, used, *rest in S:
        pick_to = rest[0] if rest and rest[0] else f"{CAST}/{hero}/{view}.png"
        if os.path.exists(pick_to):
            skipped.append(pick_to)
            continue
        files = {f"image{k + 1}": f"{CAST}/{r}" for k, r in enumerate(refs)}
        sec, sec_note = secs(len(refs), w, h)
        tid = f"rang-pepel/cast/refs/{hero}-{view}"
        seeds = override.get(tid, SEEDS)
        assert len(seeds) == 4 and len(set(seeds)) == 4, f"{tid}: seeds.json must give 4 distinct seeds"
        outs = [f"{CAST}/_tries/{hero}_{view}_s{s}.png" for s in seeds]
        wf_name = f"{hero}-{view}.json"
        workflows[wf_name] = workflow(prompt, list(files.values()), w, h, hero, view, seeds)
        sface = SFACE.format(py=SFACE_PY, cast=CAST) + " " if hero in SFACE_HEROES and kind == "image.edit" and view not in SFACE_SKIP else ""
        t = {
            "id": tid, "project": "rang-pepel", "kind": kind,
            "skill": SKILL_CAST if kind == "image.t2i" else SKILL_REFS,
            "needs": {"task": kind, "profile": PROFILE, "model": model},
            "inputs": {
                "files": files,
                "params": {
                    "character": hero, "view": view, "candidates": len(seeds), "seeds": seeds,
                    "prompt": prompt, "width": w, "height": h,
                    "engine": "FLUX.2 klein 4B fp8 in ComfyUI on 127.0.0.1:8188 (the model of every locked reference of this cast)",
                    "comfy": {"graph": f"{CAST}/scripts/stills.py batch() (klein branch)", "unet": "flux-2-klein-4b-fp8.safetensors",
                              "textEncoder": "qwen_3_4b_fp8_mixed.safetensors", "vae": "flux2-vae.safetensors", "steps": 4, "cfg": 1.0,
                              "sampler": "euler", "scheduler": "Flux2Scheduler", "referenceMegapixels": 1.0,
                              "references": "ReferenceLatent per image, in the order image1, image2"},
                    "refsSha256": {k: sha(p) for k, p in files.items()},
                    "secondsPerStill": sec, "secondsNote": sec_note,
                    "usedBy": used, "pickTo": pick_to, "pickLog": f"{CAST}/_review/picks.jsonl",
                    "workflow": f"{WF_REL}/{wf_name}", "promptField": "pos.inputs.text",
                    "comfyInputs": {comfy_name(p): {"from": p, "sha256": sha(p)} for p in files.values()},
                    "comfyInputsNote": f"LoadImage reads these names from {COMFY_INPUT}; copy any that is missing or differs (the lab's upload() does exactly this) before the run",
                    "manualFallback": {"python": VENV_PY, "script": f"{REPO}/production/jobs/rang-pepel/run_stills.py",
                                       "args": [f"{REPO}/{TASKS_REL}", tid],
                                       "why": "same graph through cast/scripts/stills.py: uploads the references itself and writes a .json beside every candidate"},
                },
            },
            "outputs": outs,
            "accept": [
                {"check": "exists"},
                {"check": "ffprobe", "width": w, "height": h},
                {"check": "human", "what": (f"Pick ONE of the 4 candidates or reject all. {sface}Look at all four at full size; "
                                             f"{what}; then the identity-qc list of {hero} in docs/series/rang-pepel/CHARACTER_BIBLE.md. "
                                             f"Then EITHER lock one: python -I production/jobs/rang-pepel/pick.py {TASKS_REL} {tid} <seed> --by <name> "
                                             f"(copies it to {pick_to}, logs its sha256) and python production/dp.py approve {TASKS_REL} {tid} --by <name>; "
                                             f"OR reject all: pick.py ... none, python production/dp.py reject {TASKS_REL} {tid} --by <name> --reason <why>, "
                                             f"put 4 new seeds for this task id in production/jobs/rang-pepel/seeds.json and rebuild before the next run.")},
            ],
            "budgetUsd": 0, "gpu": True, "dependsOn": [STAGE_ID],
        }
        gate = DECISION_GATES.get(view if hero == "mira" else None)
        if gate:
            tasks.append(decision_task(*gate))
            t["dependsOn"].append(DECISION_ID.format(gate[0]))
        tasks.append(t)
        by_hero.setdefault(hero, []).append(t)
    # One reference sheet per major character (CPU, after the picks): brief 4 "canonical visual reference sheet",
    # brief 7 "expression sheet". Built with the lab's sheet.py; it labels every cell with the file name.
    order = ["front", "three_quarter", "profile", "full_body", "wardrobe_back", "wardrobe_cloak", "hair_back", "hair_beard",
             "detail_skin_fabric", "anger", "rage", "fear", "contempt", "awe", "tears", "white_light", "pain", "tender",
             "polite_smile", "roar", "drained", "remorse", "disgust_laugh", "wet_eyes", "hand_mark", "hand_fist", "ring", "chain", "fan"]
    planned = {(t["inputs"]["params"]["character"], t["inputs"]["params"]["view"]) for t in tasks
               if "character" in t["inputs"]["params"]}
    for hero in ("aren", "mira", "gast", "jorn", "ida"):
        views = [v for v in order if os.path.exists(f"{CAST}/{hero}/{v}.png") or (hero, v) in planned]
        cells = [f"{CAST}/{hero}/{v}.png" for v in views]
        out = f"{CAST}/{hero}/reference_sheet.jpg"
        tasks.append({
            "id": f"rang-pepel/cast/sheet/{hero}", "project": "rang-pepel", "kind": "prep", "skill": SKILL_QC,
            "needs": None,
            "inputs": {"files": {v: c for v, c in zip(views, cells)},
                       "params": {"character": hero, "adapter": "lab_script", "script": "sheet.py",
                                  "args": [out, "6", "360", *cells],
                                  "note": "tools-series/sheet.py (out.jpg cols cell_w items; labels each cell with its file name), run by the lab python. Runs after the picks; every cell is a canonical file, so a rejected task leaves a hole: re-run that task first"}},
            "outputs": [out],
            "accept": [{"check": "exists"},
                       {"check": "human", "what": f"one look at the whole sheet of {hero}: every cell is the same person (except the hand and accessory cells), marks on the locked side, wardrobe the same; then the identity lock of {hero} counts as complete"}],
            "budgetUsd": 0, "gpu": False,
            "dependsOn": [t["id"] for t in by_hero.get(hero, [])],
        })
    # The runner's ComfyUI provider queues a workflow as it is: the references must already sit in ComfyUI's
    # input folder under the names the workflows load. One CPU step copies them first (stage_inputs.py).
    comfy = {}
    for t in tasks:
        comfy.update(t["inputs"]["params"].get("comfyInputs") or {})
    if comfy:
        tasks.insert(0, {
            "id": STAGE_ID, "project": "rang-pepel", "kind": "prep", "skill": SKILL_REFS, "needs": None,
            "inputs": {"files": {n: c["from"] for n, c in sorted(comfy.items())},
                       "params": {"command": ["python", "-I", f"{HERE_REL}/stage_inputs.py", TASKS_REL],
                                  "note": "copies each canonical reference to ComfyUI's input folder under the LoadImage name of the workflows; "
                                          "refuses if a reference changed since the build (rebuild first); no GPU"}},
            "outputs": [f"{COMFY_INPUT}/{n}" for n in sorted(comfy)],
            "accept": [{"check": "exists"}],
            "budgetUsd": 0, "gpu": False, "dependsOn": [],
        })
    else:
        for t in tasks:
            t["dependsOn"] = [d for d in t["dependsOn"] if d != STAGE_ID]
    doc = {"schemaVersion": 1, "project": "rang-pepel", "tasks": tasks}
    return doc, skipped, workflows


ALLOWED_KINDS = {"text.reasoning", "text.screenplay", "text.critic", "vision.review", "image.t2i", "image.edit", "video.t2v",
                 "video.i2v", "video.r2v", "video.extend", "video.edit", "speech.tts", "speech.stt", "music", "lipsync",
                 "upscale", "prep", "edit", "mix", "render", "qc"}
REQ = ("id", "project", "kind", "skill", "needs", "inputs", "outputs", "accept", "budgetUsd", "gpu", "dependsOn")


def check(doc, L, workflows=None, pin=None):
    errs = []
    E = errs.append
    if doc.get("schemaVersion") != 1 or doc.get("project") != "rang-pepel" or not isinstance(doc.get("tasks"), list):
        E("top level must be {schemaVersion:1, project:'rang-pepel', tasks:[...]}")
    ids = [t.get("id") for t in doc["tasks"]]
    if len(ids) != len(set(ids)):
        E("duplicate task ids")
    gen = 0
    for t in doc["tasks"]:
        tid = t.get("id")
        for k in REQ:
            if k not in t:
                E(f"{tid}: missing {k}")
        if t["kind"] not in ALLOWED_KINDS:
            E(f"{tid}: kind {t['kind']}")
        if not tid.startswith("rang-pepel/") or tid.count("/") != 3:
            E(f"{tid}: id must be project/episode/step/name")
        n = t["needs"]
        if t["kind"].startswith("image."):
            if not isinstance(n, dict) or n.get("profile") != PROFILE or n.get("task") != t["kind"] or set(n) != {"task", "profile", "model"}:
                E(f"{tid}: needs")
            elif n.get("model") not in (pin, None):
                E(f"{tid}: needs.model {n.get('model')!r} is not the pinned FLUX.2 klein 4B key")
        elif tid.startswith(DECISION_ID.format("")):
            pp = t["inputs"]["params"]
            if n is not None or t["gpu"] is not False or pp.get("command", [None, None, ""])[2] != f"{HERE_REL}/decision_gate.py":
                E(f"{tid}: a decision gate must have needs null, gpu false and run decision_gate.py")
        elif tid == STAGE_ID:
            pp = t["inputs"]["params"]
            if n is not None or t["gpu"] is not False or pp.get("command", [None, None, ""])[2] != f"{HERE_REL}/stage_inputs.py":
                E(f"{tid}: the staging step must have needs null, gpu false and run stage_inputs.py")
            want = {}
            for u in doc["tasks"]:
                want.update(u["inputs"]["params"].get("comfyInputs") or {})
            if sorted(t["outputs"]) != sorted(f"{COMFY_INPUT}/{k}" for k in want):
                E(f"{tid}: outputs must be exactly the ComfyUI input names the workflows load")
        else:
            pp = t["inputs"]["params"]
            if n is not None or pp.get("adapter") != "lab_script" or pp.get("script") != "sheet.py" or t["gpu"] is not False:
                E(f"{tid}: a sheet step must have needs null, adapter lab_script, script sheet.py, gpu false")
        if t["budgetUsd"] != 0:
            E(f"{tid}: budgetUsd must be 0")
        if not isinstance(t["outputs"], list) or not t["outputs"]:
            E(f"{tid}: outputs")
        if tid != STAGE_ID and not any(a.get("check") == "human" for a in t["accept"]):
            E(f"{tid}: no human check")
        for d in t["dependsOn"]:
            if d not in ids:
                E(f"{tid}: dependsOn unknown {d}")
        if t["kind"].startswith("image."):
            gen += 1
            p = t["inputs"]["params"]
            if t["gpu"] is not True:
                E(f"{tid}: gpu must be true")
            if p.get("comfyInputs") and STAGE_ID not in t["dependsOn"]:
                E(f"{tid}: must depend on {STAGE_ID} (its references are loaded by name from ComfyUI's input folder)")
            if len(t["outputs"]) != 4 or len(set(t["outputs"])) != 4:
                E(f"{tid}: needs 4 distinct candidates")
            for o in t["outputs"]:
                if os.path.exists(o):
                    E(f"{tid}: candidate already exists, would be overwritten: {o}")
            if os.path.exists(p["pickTo"]):
                E(f"{tid}: {p['pickTo']} exists: not a missing reference")
            for k, f in t["inputs"]["files"].items():
                if not os.path.exists(f):
                    E(f"{tid}: input missing {f}")
                elif sha(f) != p["refsSha256"][k]:
                    E(f"{tid}: input changed since the build {f}")
            hero, view = p["character"], p["view"]
            wf_file = os.path.join(REPO, p["workflow"])
            wf_mem = (workflows or {}).get(os.path.basename(p["workflow"]))
            if wf_mem is None and not os.path.exists(wf_file):
                E(f"{tid}: workflow file missing {p['workflow']}")
            else:
                g = wf_mem if wf_mem is not None else rd(wf_file)
                if g["pos"]["inputs"]["text"] != p["prompt"] or p.get("promptField") != "pos.inputs.text":
                    E(f"{tid}: workflow prompt differs from the task prompt")
                loads = sorted(v["inputs"]["image"] for v in g.values() if v["class_type"] == "LoadImage")
                if loads != sorted(p["comfyInputs"]):
                    E(f"{tid}: workflow LoadImage names differ from comfyInputs")
                saves = sorted(k for k, v in g.items() if v["class_type"] == "SaveImage")
                seeds = [g[f"no{j}"]["inputs"]["noise_seed"] for j in range(len(saves))]
                if saves != [f"s{j}" for j in range(4)] or seeds != p["seeds"]:
                    E(f"{tid}: SaveImage nodes must be s0..s3 with seeds {p['seeds']} in order")
                if (g["la"]["inputs"]["width"], g["la"]["inputs"]["height"]) != (p["width"], p["height"]):
                    E(f"{tid}: workflow size differs")
            for name, c in p["comfyInputs"].items():
                if sha(c["from"]) != c["sha256"]:
                    E(f"{tid}: comfy input source changed {c['from']}")
            if hero == "mira" and view == "brooch":
                if L["mira"]["block"] in p["prompt"]:
                    E(f"{tid}: a macro of the brooch must not carry Mira's face passport")
                if DECISION_ID.format("1") not in t["dependsOn"]:
                    E(f"{tid}: must wait for founder decision 1 ({DECISION_ID.format('1')})")
            elif hero != "shepherd" and view != "hand_fist" and L[hero]["block"] not in p["prompt"]:
                E(f"{tid}: identity lock text not verbatim in the prompt")
            if hero == "mira" and view == "hand_fist" and L["mira"]["block"] in p["prompt"]:
                E(f"{tid}: must not carry Mira's passport (episode 3 rule)")
            if hero == "shepherd" and p["prompt"] != L["shepherd"]["front_prompt"]:
                E(f"{tid}: shepherd prompt must be props.json word for word")
            if (p["width"], p["height"]) not in ((1088, 1440), (1088, 1920)):
                E(f"{tid}: size {p['width']}x{p['height']}")
            for bad in ("child", "teen", "girl", "boy", "nude", "naked", "sexy", "lingerie"):
                if f" {bad}" in " " + p["prompt"].lower().replace(",", " ").replace(".", " "):
                    E(f"{tid}: forbidden word '{bad}' in prompt")
    return errs, gen


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="check the existing file, do not rebuild")
    ap.add_argument("--model", default=None, help="exact registry key in needs.model of the image tasks (default: the pinned FLUX.2 klein 4B fp8 key read from registry.json); 'none' lets the profile decide")
    a = ap.parse_args()
    L, _, notes = load_locks()
    for n in notes:
        print("NOTE", n)
    pin = pinned_key()
    model = pin if a.model is None else (None if a.model == "none" else a.model)
    workflows = None
    if a.check:
        doc = rd(OUT)
        skipped = []
    else:
        doc, skipped, workflows = build(L, model)
    errs, gen = check(doc, L, workflows, model if model else pin)
    for e in errs:
        print("ERROR", e)
    if errs:
        sys.exit(1)
    if not a.check:
        for old in os.listdir(WF_DIR):
            if old.endswith(".json") and old not in workflows:
                os.remove(f"{WF_DIR}/{old}")       # a task that dropped out (its reference exists now)
        for name, g in workflows.items():
            with open(f"{WF_DIR}/{name}", "w", encoding="utf-8", newline="\n") as f:
                json.dump(g, f, ensure_ascii=False, indent=1)
                f.write("\n")
        with open(OUT, "w", encoding="utf-8", newline="\n") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")
    gpu_s = sum((t["inputs"]["params"].get("secondsPerStill") or 0) * 4 for t in doc["tasks"] if t["kind"].startswith("image."))
    unknown = sum(1 for t in doc["tasks"] if t["kind"].startswith("image.") and t["inputs"]["params"].get("secondsPerStill") is None)
    heroes = {}
    for t in doc["tasks"]:
        if t["kind"].startswith("image."):
            heroes[t["inputs"]["params"]["character"]] = heroes.get(t["inputs"]["params"]["character"], 0) + 1
    print(f"OK {OUT if not a.check else 'checked ' + OUT}")
    print(f"needs.model of the image tasks: {model}  (registry key of {KLEIN_ID}; local-free routes image.t2i and image.edit only to it)")
    n_stage = sum(1 for t in doc["tasks"] if t["id"] == STAGE_ID)
    n_gate = sum(1 for t in doc["tasks"] if t["id"].startswith(DECISION_ID.format("")))
    print(f"tasks {len(doc['tasks'])}: staging {n_stage}, founder decision gates {n_gate}, generation {gen} ({gen * 4} candidates), "
          f"sheets {len(doc['tasks']) - gen - n_stage - n_gate}; per character {heroes}")
    print(f"already present, not tasks: {len(skipped)}" + ("".join(f"\n  {s}" for s in skipped) if skipped else ""))
    print(f"sampling estimate from measured seconds per still: {gpu_s} s for the tasks with a measurement; {unknown} tasks without one (+ model load)")


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main()
