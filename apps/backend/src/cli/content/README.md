# Content importer and demo catalogue

Two commands put finished films and series on the platform through the real upload path: the same services, checks and audit log as the panel. A third one gives episodes without a picture a frame of their video. Nothing here writes a table that the platform would not write.

| Command                                                                      | What it does                                                               | Ends with                                                                                                                   |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `import.js <folder> --as <staff e-mail>`                                     | Imports one title from a folder with `manifest.json`                       | Episodes in `READY_FOR_REVIEW`. The producer confirms the rights (G6), the owner approves the publication (G8) in the panel |
| `import.js <folder> --demo [--as <test account>]`                            | The same for test material, then publishes it                              | Public, `is_test` everywhere. Refused in production                                                                         |
| `demo.js <kit folder> --clips <folder> [--clips <folder>] [--work <folder>]` | Makes the demo catalogue from generated clips and imports it with `--demo` | Three public demo titles. A second run changes nothing, new clips replace the old ones. Refused in production               |
| `pictures.js [--series <slug>] [--dry-run]`                                  | Takes a picture from the video for every episode that has none             | Every tile with a picture, or a list of the episodes whose opening is too dark. A second run changes nothing                |

Build first (`npm run build -w apps/backend`), then run from the repository root, for example:

```sh
node apps/backend/dist/cli/content/import.js D:/deliveries/rang-pepel --as producer@example.com
node apps/backend/dist/cli/content/demo.js C:/project/vyora-lab/kit-cinematic \
  --clips C:/project/vyora-lab/episodes/rang-pepel \
  --clips C:/project/vyora-lab/outputs/recipe
```

The commands read `apps/backend/.env` like the application. A second run of either command continues where the first one stopped and repeats nothing: files are recognised by their SHA-256, episodes by their number, texts by their language. It never overwrites what somebody changed in the panel, and it does not touch an episode that left the state `DRAFT`. When the folder has another video for such an episode, the result says so in a note, and a producer replaces the video in the panel. Only a demo replaces it by itself (see below).

**Pictures of episodes.** The media worker takes one frame when the video of an episode is finished and the episode has no picture: sharp, bright, with a person or movement, from the first third and never from the first seconds (BR-114). `pictures.js` does the same for episodes from before that step, also in production; it runs beside the workers and starts no encodes. A picture that a person chose is never touched. The site shows the new ones within half a minute.

**Encodes.** The import waits until every episode is packaged and checked (G5). In development the command does that work itself (`PROCESS_ROLE=all` unless the environment says otherwise). In production it starts with `PROCESS_ROLE=api`, and a process with `PROCESS_ROLE=worker-media` must run. After two hours without a result the import stops with that hint.

**Permissions.** `--as` names an existing, active staff account. Its roles decide what the import may do: `content_manager` or `creator` for the title and the files. Only an owner (`economy.config.edit`) sets the number of free episodes; for anybody else the automatic number of BR-101 stays, and the result says so. Nobody signs in and no session is made; the audit log names the account with the user agent `cli:content`.

## A script for the video studio

`script.js` puts a finished script into the video studio: the project, the episode and a frozen version of the script.

```sh
node apps/backend/dist/cli/content/script.js docs/series/<slug>/e01.studio.txt --title "<title>" \
  [--logline <text>] [--language ru] [--episode 1] [--episode-title <text>] [--as <staff e-mail>]
```

- **Text.** The format of the script editor (`packages/contracts/src/script-text.ts`): a heading starts a scene, «ШОТ 07 · 5 с · крупный · название» starts a shot, the lines below describe it, and «ПРОМПТ: …» is the text for the video model. A blank line ends the shot.
- **Checks first.** A shot without a prompt, a shot over 4000 characters and a prompt that the safety rules refuse are all named before anything is written.
- **It stops at G1.** A person reads the script in the studio and approves it. Then «Сцены и шоты из сценария» on the board makes every scene and shot with its prompt. Neither step generates anything or costs money.
- **Account.** Without `--as` the test account `demo-producer@dastovia.test` is the author, so a real person can approve; refused in production. With `--as` the author is that member of staff, and somebody else approves.
- **Repeat.** The same text changes nothing. A changed text becomes the next version. When a person has frozen a newer version in the studio, the old text is refused. An open draft that a person is writing is never replaced.
- **Encoding.** The file must be UTF-8. Windows-1251 and UTF-16 are refused.

## The folder

```
<folder>/
  manifest.json
  poster.jpg            portrait, 2:3 is what the screens expect
  cover.jpg             landscape, 16:9
  e01/video.mp4         vertical 9:16, at least 720 px wide, SDR, at most 4 hours
  e01/ru.vtt            subtitles (WebVTT or SRT)
  e01/en.vtt
  e01/en.m4a            a dubbed sound track (optional)
  e02/...
```

Names are free; the manifest points to every file with a path inside the folder, written with `/`. Nothing outside the folder can be uploaded. Allowed types: video `.mp4 .mov`, sound `.wav .mp3 .m4a .aac .flac`, pictures `.png .jpg .jpeg .webp .avif`, subtitles `.vtt .srt`. Every file is checked by the upload gate of the platform; a refused file stops the import with its reason.

## manifest.json

Checked with zod before anything is created (`manifest.ts`). All problems of the folder, missing or empty files included, are reported at once.

```jsonc
{
  "series": {
    "slug": "rang-pepel", // lower case, digits and "-"; the address of the title, unique
    "contentType": "SERIES", // or "FILM": exactly one episode with the number 1, no free episodes
    "originalLanguage": "ru", // the language of the picture; its texts are required
    "freeEpisodeCount": 3, // set only by an owner, otherwise a remark in the result
    "rating": "AGE_16", // ALL, AGE_13, AGE_16, AGE_18
    "completion": "ONGOING", // optional: ONGOING (default), COMPLETED
    "isAiGenerated": true, // gives the title its AI label; sound and translation labels follow the files
    "translations": {
      // one entry per language
      "ru": { "title": "РАНГ: ПЕПЕЛ", "synopsis": "…", "tagline": "…" }, // tagline optional
      "en-US": { "title": "RANK: ASH", "synopsis": "…" },
    },
    "genres": ["fantasy", "rise-to-power"], // 1 to 5 slugs of the platform; the first is the main genre
    "poster": "poster.jpg",
    "cover": "cover.jpg",
  },
  "episodes": [
    {
      "number": 1,
      "video": "e01/video.mp4", // the picture with its original sound
      "translations": { "ru": { "title": "Кристалл молчит" }, "en-US": { "title": "The Crystal Is Silent" } },
      "audio": [
        // other languages; the original sound comes from the video
        { "language": "en-US", "file": "e01/en.m4a", "isAiVoice": true },
      ],
      "subtitles": [
        { "language": "ru", "file": "e01/ru.vtt" },
        { "language": "en-US", "file": "e01/en.vtt", "isMachineTranslated": true }, // default false
      ],
    },
  ],
  "rights": {
    // one entry for EVERY file above, and none for another file
    "e01/video.mp4": {
      "rightsType": "ORIGINAL_AI",
      "notes": "Wan 2.2 I2V A14B with the lightx2v 4-step LoRAs (Apache-2.0), voices Qwen3-TTS (Apache-2.0)",
    },
    "poster.jpg": {
      "rightsType": "LICENSED",
      "licensor": "Studio X",
      "licenseRef": "SX-2026-14",
      "territories": ["KG", "KZ"],
      "endsAt": "2028-01-01T00:00:00Z",
    },
  },
}
```

- **rights** has no default on purpose: whoever delivers a file writes where it comes from. `rightsType` is `ORIGINAL_AI`, `LICENSED`, `OWNED_UPLOAD` or another value of the contract except `UNKNOWN`; `LICENSED` needs `licensor` and `licenseRef`. `territories` empty means the whole world. A corrected entry reaches the record on the next run.
- **Texts** of other languages are stored `IN_REVIEW`: a reviewer approves them in the panel. The original texts are the ones the producer wrote.
- **Other languages** (dubs, subtitles) stay `IN_REVIEW` until their language gate G7 approves them; the episode is published in its original language first.

## Demo catalogue

`demo.js` makes, in a work folder (default: `<temp>/dastovia-demo-catalog`), one import folder per title and imports each with `--demo`:

| Title                      | Shape                                                | Why                              |
| -------------------------- | ---------------------------------------------------- | -------------------------------- |
| Demo: The Name on the Will | series, 12 short episodes, 10 free, English original | episodes 11 and 12 show the lock |
| Demo: Hall of Ranks        | series, 5 episodes, 3 free, Russian original         | the shape of the launch series   |
| Demo: Rooftop at Dusk      | film                                                 | the film pages                   |

- **Footage.** Episodes are cut only from generated video clips (`--clips`, every `.mp4` below the folders, in the given order, so the first folder is used first: put the finished shots of «РАНГ: ПЕПЕЛ» first as they appear). Vertical clips of at least 1.5 s are used, up to 6 s of each; files named `still_move*` are left out, because the founder rejected stills with a camera move as a demo (2026-12-16). Without any clip the command stops. The photos of the kit are only posters and covers, the synthetic score of the kit runs under the clips' own sound. Subtitles in English and Russian carry the episode title and the tagline.
- **Accounts.** `demo-producer@dastovia.test` makes the titles with the permissions of a creator and a content manager; `demo-reviewer@dastovia.test` verifies the rights (G6), publishes (G8) and sets the free episodes. Both are made on the first run as test accounts, without a password and without accepted legal documents, so nobody can sign in with them. Their permissions are given by the command for one run and are not stored as roles, so after the run no account holds them. Two accounts keep the rule that nobody approves their own work.
- **Test material.** Every file is uploaded by a test account and is `is_test`, its derived pictures too. Check: `SELECT count(*) FROM media_assets WHERE NOT is_test` is 0 on a database with only the demo.
- **Repeat.** A folder is made again only when its recipe changed (clips, kit files, titles; `build.json`). A second run changes nothing in the database.
- **New footage.** Run `demo.js` again with the new `--clips` folder first when the shoot delivers. Every demo episode whose video changed gets the new cut: it goes offline while the cut is packaged and checked (G5), is submitted again and published by the demo reviewer (G8). Its rights checklist stays verified, and the subtitles of the original language go live with the new cut. Texts of a title that is already public, and subtitles of an episode whose video stayed the same, are not changed by a run: that is done in the panel.
- **Languages.** The subtitles in the other language wait for their language gate G7 (`IN_REVIEW`), which comes with the localization desk (W4-6). Until then the feed, the home rails and the lists show a demo title only to viewers whose content languages contain its original language: «The Name on the Will» and «Rooftop at Dusk» in English, «Hall of Ranks» in Russian. Search and the series pages show all three to everybody. To see all of them in the feed and the lists, sign in and set the content languages `ru` and `en-US` in the preferences, or ask the feed with `allLanguages=true` ("Show all languages").
- **Production.** Refused with `NODE_ENV=production`, before anything is read, and again by the application configuration.

## РАНГ: ПЕПЕЛ

The launch series comes through `import.js` like any title, as soon as the shoot (`.claude/workflows/dastovia-rang-pepel-shoot.js`) has delivered. The lab folder `C:/project/vyora-lab/episodes/rang-pepel` belongs to the film crew; make the import folder beside it and never write into the lab.

| Import folder             | Taken from the delivery                                                                                                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e0N/video.mp4`           | the cut named in the first line of `e0N/READY.txt`, in its version **without burned-in captions** (the platform shows subtitles itself); 1080x1920, 24 fps                                                          |
| `e0N/ru.vtt`              | `e0N/final/subs/` Russian WebVTT (or the SRT beside the cut)                                                                                                                                                        |
| `e0N/<lang>.vtt`          | `e0N/final/subs/`, `isMachineTranslated: true` while they are machine drafts                                                                                                                                        |
| `e0N/<lang>.m4a`          | the sound of `e0N/final/rang-pepel_e0N_<lang>.mp4`: `ffmpeg -i rang-pepel_e01_en.mp4 -vn -c:a copy e01/en.m4a`, `isAiVoice: true`. Where the dub has its own lip sync, the platform still shows the Russian picture |
| `poster.jpg`, `cover.jpg` | from the branding of the series (W5), not from a frame grab                                                                                                                                                         |
| `rights`                  | per file from `LICENSES.md` of the series: `ORIGINAL_AI`, with the models of the stage in `notes` (FLUX.2 klein 4B, Wan 2.2, LatentSync 1.5, Qwen3-TTS, ACE-Step 1.5, CC0 effects of FSD50K)                        |

Series fields: `slug` `rang-pepel`, `SERIES`, `originalLanguage` `ru`, `freeEpisodeCount` 3 (the owner confirms it), `rating` `AGE_16`, `genres` `["fantasy", "rise-to-power"]`, `isAiGenerated` true, texts from `docs/series/rang-pepel/series.json` (title, plots, hooks). The English title is not decided yet.

Then: the import ends in `READY_FOR_REVIEW`; the producer fills the rights checklist (the voices are designed, no real person; the faces are original, the likeness check of `LICENSES.md` is still open), the owner verifies it and publishes in the panel.
