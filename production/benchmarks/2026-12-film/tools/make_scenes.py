"""make_scenes.py: compose scenes.json, the frozen inputs of the 2026-12 film benchmark, from the series files.

Run once (already run on 2026-12-17); scenes.json is the frozen artifact and is committed. Re-running it after the
shoot edits shots.json would change the benchmark, so it refuses to overwrite unless --force is given.
    python -I production/benchmarks/2026-12-film/tools/make_scenes.py [--force]
Reads: docs/series/rang-pepel/series.json, LAB/episodes/rang-pepel/e01/shots.json, the production keyframe prompts
(e01/keys/s11a_s3.json, e01/keys/s01a_s2.json), the production Wan prompt of the s01a select
(e01/clips/s01a_k2_w2/s01a_k2_w2.json) and the dry voice lines (e01/audio/voice/*.wav).
"""
import os
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_common import BENCH, REPO, SERIES_LAB, LAB, bench_path, dump_json, load_json, sha256_file  # noqa: E402

FILM_SUFFIX = " Cinematic film scene, realistic physics, natural motion."  # appended by e01/work/wanjob.py

WARDROBE = {
    "aren": ["worn charcoal wool tunic with a torn collar",
             "cracked iron ring on a brown leather cord around the neck",
             "dull ash-grey circular mark on the back of the right hand"],
    "mira": ["fitted emerald green velvet coat with a high collar",
             "silver leaf brooch on the left side of the chest",
             "softly glowing silver leaf-shaped mark on the back of the right hand"],
}
MARKS = {
    "aren": ["storm-grey eyes", "one narrow silver streak in the black hair at the left temple",
             "pale crescent-shaped burn scar along the left side of the jaw", "light stubble",
             "slightly crooked nose, high cheekbones", "messy chin-length black hair"],
    "mira": ["large amber eyes", "small mole under the right eye",
             "thick natural black curls pinned up with two loose strands", "deep brown skin",
             "oval face with soft full cheeks and a strong chin"],
}


CLOSED_LIPS = "lips closed and softly pressed together, the moment before she speaks"


def wav_seconds(path):
    w = wave.open(path)
    try:
        return round(w.getnframes() / w.getframerate(), 3)
    finally:
        w.close()


def rel(path):
    p = path.replace("\\", "/")
    return p[len(LAB) + 1:] if p.startswith(LAB + "/") else p


def main():
    out = bench_path("scenes.json")
    if os.path.exists(out) and "--force" not in sys.argv:
        print("scenes.json exists and is frozen; use --force to rebuild it on purpose")
        return 1
    bible_path = os.path.join(REPO, "docs", "series", "rang-pepel", "series.json")
    bible = load_json(bible_path)
    e01_path = SERIES_LAB + "/e01/shots.json"
    e01 = load_json(e01_path)
    shots = {s["id"]: s for s in e01["shots"]}
    cast = {c["id"]: c for c in e01["cast"]}
    key_s11a_path = SERIES_LAB + "/e01/keys/s11a_s3.json"
    key_s01a_path = SERIES_LAB + "/e01/keys/s01a_s2.json"
    take_s01a_path = SERIES_LAB + "/e01/clips/s01a_k2_w2/s01a_k2_w2.json"
    key_s11a, key_s01a, take_s01a = load_json(key_s11a_path), load_json(key_s01a_path), load_json(take_s01a_path)
    style, hall, crystal = bible["style"], bible["hall"], bible["crystal"]

    def character(cid):
        c = cast[cid]
        assert c["age"] >= 18, cid
        return {"id": cid, "nameRu": c["nameRu"], "age": c["age"],
                "canonicalFace": f"episodes/rang-pepel/cast/{cid}/front.png",
                "look": c["look"], "wardrobe": c["wardrobe"],
                "identityMarks": MARKS[cid], "wardrobeChecklist": WARDROBE[cid]}

    # 1. Dialogue close-up that needs lip sync: e01 s11a, Mira.
    s = shots["s11a"]
    line = s["lineRu"]
    voice = SERIES_LAB + "/e01/audio/voice/s11a_mira.wav"
    dialogue = {
        "id": "dialogue",
        "title": "Мира, крупный план с репликой",
        "type": "dialogue close-up, lip sync required",
        "source": {"episode": "e01", "shot": "s11a", "bibleScene": s["bibleScene"] or None,
                   "productionKeyframePrompt": rel(key_s11a_path),
                   "why": "near-frontal speaking face of the female lead, a smooth face (talk.sh default mode, the case "
                          "RECIPE.md measured), hard single-source light and tears: the hardest test of realism and "
                          "lip sync in episode 1; every input already exists"},
        "targetSec": 3.0, "editSec": s["seconds"],
        "screenplay": {"whatRu": s["action"], "speaker": s["speaker"], "lineRu": line, "delivery": s["delivery"],
                       "soundRu": s["sound"], "framing": s["framing"], "camera": s["camera"]},
        "characters": [character("mira")],
        "location": {"nameRu": s["location"],
                     "text": hall + " The hall has sunk into darkness, the low stone pedestal in the centre is broken "
                                    "and empty, pale crystal shards glimmer on the marble.",
                     "light": "hard white light from the left is the only light; weak silver glow from below on the chin"},
        "refs": [rel(r) for r in key_s11a["refs"]],
        "shotList": [{"shot": 1, "framing": "close-up, near-frontal, frame ends at the collarbones",
                      "camera": "almost locked, holds close",
                      "beats": [{"t": 0.0, "what": "tears standing in her eyes, looking just past the lens to the left"},
                                {"t": 0.1, "what": "she whispers the line; a tear slides down her cheek"},
                                {"t": 2.75, "what": "line ends; brows lift in amazement, she leans towards the light"}]}],
        "prompts": {
            # RECIPE.md section 5: the first frame of a lip-sync shot has the lips CLOSED; the e01 prompt
            # said "lips parting" (review finding), which every LatentSync arm would have inherited
            "keyframe": key_s11a["prompt"].replace("lips parting", CLOSED_LIPS),
            "motion": s["motionPrompt"] + " Her words, whispered in Russian: «" + line + "»" + FILM_SUFFIX,
            "textToVideo": s["keyframePrompt"].replace("lips parting", CLOSED_LIPS) + " " + s["motionPrompt"]
            + " Her words, whispered in Russian: «" + line + "»",
        },
        "audio": {"voiceWav": rel(voice), "voiceSec": wav_seconds(voice), "voiceAt": s["voiceAt"],
                  "lipVisible": True, "talkMode": "default",
                  "voiceLicence": "Qwen3-TTS 1.7B VoiceDesign, Apache-2.0, designed voice (voices/voices.json)"},
        "productionControl": None,
    }

    # 2. Action beat with physical contact and motion: e01 s01a, Aren shoved onto the marble.
    s = shots["s01a"]
    action = {
        "id": "action",
        "title": "Арена толкают на мрамор",
        "type": "action beat: physical contact (shove, palms and knees hit stone), fast body motion, ash cloud, handheld jolt",
        "source": {"episode": "e01", "shot": "s01a", "bibleScene": s["bibleScene"],
                   "productionKeyframePrompt": rel(key_s01a_path), "productionTake": rel(take_s01a_path),
                   "why": "the opening impact of the series: contact, weight, cloth and particles, plus the hero's face; "
                          "pipeline A already has a select of this exact prompt (s01a_k2_w2), a production control"},
        "targetSec": 3.0, "editSec": s["seconds"],
        "screenplay": {"whatRu": s["action"], "speaker": None, "lineRu": None,
                       "offscreenRu": shots["s01b"]["lineRu"], "soundRu": s["sound"], "framing": s["framing"],
                       "camera": s["camera"]},
        "characters": [character("aren")],
        "location": {"nameRu": s["location"], "text": hall + " " + crystal,
                     "light": "cold blue shadows against a warm ember key light, the crystal glowing blue"},
        "refs": [rel(r) for r in key_s01a["refs"]],
        "shotList": [{"shot": 1, "framing": "low-angle medium close shot from floor level",
                      "camera": "handheld, sharp jolt on the impact",
                      "beats": [{"t": 0.0, "what": "shoved from behind by a white sleeve, falling forward"},
                                {"t": 1.0, "what": "palms and knees hit the marble, the bucket tips, ash bursts"},
                                {"t": 2.0, "what": "shoulders drop, hair swings forward, the crowd laughs"}]}],
        "prompts": {
            "keyframe": key_s01a["prompt"],
            "motion": take_s01a["prompt"],
            "textToVideo": s["keyframePrompt"] + " " + s["motionPrompt"],
        },
        "audio": {"voiceWav": None, "lipVisible": False},
        "productionControl": {"take": "episodes/rang-pepel/e01/clips/s01a_k2_w2/s01a_k2_w2.mp4",
                              "keyframe": "episodes/rang-pepel/e01/keys/s01a_s2.png",
                              "note": "made by the series shoot on 2026-12-17 with the same prompts; shown to judges "
                                      "as an extra blind clip, never counted as one of pipeline A's benchmark takes"},
    }

    # 3. Wide shot with two characters and the location: bible s02 «Защита» (e01 s03a) restaged as a wide two-shot.
    s = shots["s03a"]
    frame = ("Low-angle wide shot from floor level, both people small but sharp in the lower half of the picture. "
             "On the right the man kneels on his hands and knees in a spill of grey ash beside a tipped iron bucket, "
             "his face turned up towards her. A step in front of him the woman has just stepped forward and stopped, "
             "facing the camera, one arm thrown out to the side as a barrier above him, chin raised, lips closed, "
             "eyes blazing at someone beyond the camera. Behind them the whole hall opens up.")
    preamble = ("The kneeling man is the same person as in image 1 and the standing woman is the same person as in "
                "image 2: exactly the same faces, hair and clothes. One narrow silver streak runs through his black hair "
                "at the temple on the left side, and one old healed pale crescent scar lies on his jaw on the same side; "
                "she has one small mole under the eye. The skin is otherwise whole: no wounds, no cuts, no blood. "
                "The place is the hall in image 3. The crystal is one single huge rough pillar, taller than a man; "
                "there is only this one crystal and nobody holds any other crystal. ")
    a, m = cast["aren"], cast["mira"]
    keyframe_wide = (preamble + frame + " " + a["look"] + ", " + a["wardrobe"] + ". " + m["look"] + ", " + m["wardrobe"]
                     + ". " + hall + " " + crystal + " " + style)
    motion_wide = ("She plants her feet and holds her arm out to the side, her loose curls and the hem of the coat swing "
                   "from the sudden stop. The man on the floor lifts his head and looks up at her. The laughter of the "
                   "mages behind them falters and heads turn towards her. Slow push in from the low angle, slight "
                   "handheld sway." + FILM_SUFFIX)
    voice_w = SERIES_LAB + "/e01/audio/voice/s03a_mira.wav"
    wide = {
        "id": "wide",
        "title": "Мира закрывает Арена собой, общий план зала",
        "type": "wide two-shot: two characters and the location (Hall of Ranks with the crystal)",
        "source": {"episode": "e01", "shot": "s03a (restaged as a wide)", "bibleScene": s["bibleScene"],
                   "productionKeyframePrompt": None,
                   "why": "episode 1 has no wide shot with two characters; this is bible scene s02 «Защита» as one "
                          "wide frame, written for the benchmark from the bible's own text blocks (cast look and "
                          "wardrobe, hall, crystal, style) word for word, plus a new frame sentence and motion"},
        "targetSec": 3.0, "editSec": None,
        "screenplay": {"whatRu": "Мира вылетает из рядов и встаёт между Ареном и залом, рука в сторону, как барьер. "
                                 "Арен на коленях в пепле поднимает на неё глаза. Смех зала сбивается.",
                       "speaker": "mira", "lineRu": s["lineRu"], "lineIs": "off-screen in the edit (faces too small "
                                                                          "for lip sync); not scored for lip sync",
                       "soundRu": s["sound"], "framing": "общий, снизу с уровня пола", "camera": "наезд, лёгкая ручная"},
        "characters": [character("aren"), character("mira")],
        "location": {"nameRu": "Зал Рангов, Кристалл горит синим", "text": hall + " " + crystal,
                     "light": "cold blue shadows against a warm ember key light, the crystal glowing blue"},
        "refs": ["episodes/rang-pepel/cast/aren/full_body.png", "episodes/rang-pepel/cast/mira/full_body.png",
                 "episodes/rang-pepel/props/crystal_lit.png"],
        "shotList": [{"shot": 1, "framing": "low-angle wide two-shot from floor level",
                      "camera": "slow push in, slight handheld sway",
                      "beats": [{"t": 0.0, "what": "she has just stopped in front of him, arm out"},
                                {"t": 1.0, "what": "curls and coat hem settle; he lifts his head to her"},
                                {"t": 2.0, "what": "laughter falters, heads in the crowd turn to her"}]}],
        "prompts": {"keyframe": keyframe_wide, "motion": motion_wide,
                    "textToVideo": frame + " " + a["look"] + ", " + a["wardrobe"] + ". " + m["look"] + ", "
                    + m["wardrobe"] + ". " + hall + " " + crystal + " " + style + " " + motion_wide[:-len(FILM_SUFFIX)]},
        "audio": {"voiceWav": rel(voice_w), "voiceSec": wav_seconds(voice_w), "voiceAt": shots["s03a"]["voiceAt"],
                  "lipVisible": False},
        "productionControl": None,
    }

    scenes = [dialogue, action, wide]
    for sc in scenes:
        assert len(sc["refs"]) <= 3, "Qwen-Image-3.0 takes at most 3 reference images: every pipeline gets the same 3"
        for c in sc["characters"]:
            assert c["age"] >= 18

    src = {}
    for p in [bible_path, e01_path, key_s11a_path, key_s01a_path, take_s01a_path]:
        src[rel(p) if p.startswith(LAB) else os.path.relpath(p, REPO).replace("\\", "/")] = sha256_file(p)
    data = {
        "schemaVersion": 1,
        "benchmark": "2026-12-film",
        "series": "rang-pepel",
        "titleRu": bible["titleRu"],
        "created": "2026-12-17",
        "frozen": True,
        "note": "Frozen inputs: every pipeline gets exactly these texts and files. Paths are relative to the media lab "
                "(C:/project/vyora-lab). Change nothing after the first generation; a change means a new benchmark.",
        "sourcesSha256": src,
        "common": {
            "aspect": "9:16",
            "takesPerScene": 3, "seeds": [1, 2, 3],
            "keyframe": {"w": 960, "h": 1696, "note": "the size the e01 shoot uses for FLUX.2 klein stills"},
            "generate": {
                "local": {"w": 704, "h": 1280, "frames": 73, "fps": 24, "steps": 4, "cfg": 1.0, "shift": 5,
                          "sampler": "euler", "scheduler": "simple", "loras": ["longlive_plug_wan22_5b_few-step_comfy",
                                                                               "longlive_plug_wan22_5b_cfg_comfy"],
                          "source": "C:/project/vyora-lab/results/RECIPE.md section 1 and 4"},
                "hosted": {"durationSec": 3, "resolution": "720P", "ratio": "9:16", "audio": True,
                           "negativePrompt": None, "promptRewrite": "off wherever the API offers automatic prompt rewriting (identical text for every pipeline)",
                           "note": "3 s is the shortest whole-second length that covers the judged window; 1080P only "
                                   "in the optional tier round"}},
            "judgedWindow": {"startSec": 0.0, "durationSec": 3.0, "fps": 24, "frames": 72,
                             "rule": "every delivered take is cut mechanically to its first 3.0 s; no editor picks "
                                     "an in-point"},
            "deliver": {"w": 1080, "h": 1920, "fps": 24},
            "negativePrompt": None,
            "filmSuffix": FILM_SUFFIX.strip(),
            "style": style,
        },
        "scenes": scenes,
    }
    dump_json(out, data)
    print("wrote", out, "scenes:", [s["id"] for s in scenes])
    return 0


if __name__ == "__main__":
    sys.exit(main())
