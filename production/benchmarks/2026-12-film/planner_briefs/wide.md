You are the director of photography of a vertical (9:16) live-action dark fantasy series. The look is cinematic and
photoreal, never flat or illustrative. All characters are fictional adults; describe nobody as resembling a real person.

Plan scene **wide** as 1 to 3 shots that together last about `targetSec` seconds. For each shot write:
- `seconds`, `framing`, `camera` (one move, plain words), `action` (what the viewer sees, in order);
- `speaker` and `lineRu` if someone speaks on camera (the Russian line exactly as given, or null);
- `keyframePrompt`: an English prompt for an image model that draws the first frame **in the middle of the action**,
  with the characters' look and wardrobe copied word for word from the fields below, the location, and the style
  sentence word for word at the end;
- `motionPrompt`: an English prompt for an image-to-video model: the action first, the reaction of others second,
  the camera last. Say what you want; do not list what you do not want.

For a speaking close-up: the first frame has the lips closed, the face near-frontal and 280-320 px wide in a 704-px
wide frame (upper half of the picture).

Answer with one JSON object only, matching `production/benchmarks/2026-12-film/plan.schema.json`:
`{"scene": "...", "planner": "...", "model": "...", "shots": [...], "notes": "..."}`.

Scene fields (JSON):

{
 "scene": "wide",
 "aspect": "9:16",
 "targetSec": 3.0,
 "screenplay": {
  "whatRu": "Мира вылетает из рядов и встаёт между Ареном и залом, рука в сторону, как барьер. Арен на коленях в пепле поднимает на неё глаза. Смех зала сбивается.",
  "speaker": "mira",
  "lineRu": "Он имеет право на испытание, как любой из вас!",
  "lineIs": "off-screen in the edit (faces too small for lip sync); not scored for lip sync",
  "soundRu": "Быстрые каблуки по камню, шорох бархата. Смех обрывается на полуслове.",
  "framing": "общий, снизу с уровня пола",
  "camera": "наезд, лёгкая ручная"
 },
 "characters": [
  {
   "id": "aren",
   "nameRu": "Арен Тал",
   "age": 29,
   "look": "Aren Tal, a 29-year-old man, lean and tall, angular face with high cheekbones and a slightly crooked nose, light olive skin, storm-grey eyes, straight dark eyebrows, messy chin-length black hair with one narrow silver streak at the left temple, light stubble, a pale crescent-shaped burn scar along the left side of the jaw",
   "wardrobe": "wearing a worn charcoal wool tunic with a torn collar, a cracked iron ring on a brown leather cord around the neck, a dull ash-grey circular mark on the back of the right hand, colour palette of charcoal, ash grey and ember orange",
   "identityMarks": [
    "storm-grey eyes",
    "one narrow silver streak in the black hair at the left temple",
    "pale crescent-shaped burn scar along the left side of the jaw",
    "light stubble",
    "slightly crooked nose, high cheekbones",
    "messy chin-length black hair"
   ],
   "wardrobeChecklist": [
    "worn charcoal wool tunic with a torn collar",
    "cracked iron ring on a brown leather cord around the neck",
    "dull ash-grey circular mark on the back of the right hand"
   ]
  },
  {
   "id": "mira",
   "nameRu": "Мира Ланн",
   "age": 28,
   "look": "Mira Lann, a 28-year-old woman, oval face with soft full cheeks and a strong chin, deep brown skin, large amber eyes, a small mole under the right eye, thick natural black curls pinned up with two loose strands",
   "wardrobe": "wearing a fitted emerald green velvet coat with a high collar and a silver leaf brooch on the left side of the chest, a softly glowing silver leaf-shaped mark on the back of the right hand, colour palette of emerald, silver and warm brown",
   "identityMarks": [
    "large amber eyes",
    "small mole under the right eye",
    "thick natural black curls pinned up with two loose strands",
    "deep brown skin",
    "oval face with soft full cheeks and a strong chin"
   ],
   "wardrobeChecklist": [
    "fitted emerald green velvet coat with a high collar",
    "silver leaf brooch on the left side of the chest",
    "softly glowing silver leaf-shaped mark on the back of the right hand"
   ]
  }
 ],
 "location": {
  "nameRu": "Зал Рангов, Кристалл горит синим",
  "text": "Inside the Hall of Ranks, a vast round stone hall with a white marble floor, tall pale columns and rows of mages in long robes out of focus in the background. In the centre of the hall a man-high raw crystal stands on a low stone pedestal, glowing cold blue from inside.",
  "light": "cold blue shadows against a warm ember key light, the crystal glowing blue"
 },
 "style": "Photorealistic live-action dark fantasy film still, large-format cinema camera, 40mm lens, shallow depth of field, volumetric haze, cold blue shadows against a warm ember key light, natural skin texture with visible pores, real fabric, fine film grain, vertical 9:16 composition, no text, no lettering, no watermark."
}
