---
name: live2d-reviewer
description: >-
  Automated Live2D character & rig quality assurance (QA) reviewer powered by
  Gemini Decision 1 (`gemini-decision-1`). Use this skill when the user asks to
  inspect, grade, review, or accept a Live2D avatar, layered RGBA decomposition,
  facial expressions (blink, wink, mouth open, blush, tilt), art style fidelity
  (Genshin / anime cel-shaded Live2D), or UI layout before shipping.
---

# Live2D Reviewer (Gemini Decision 1)

Use this skill to run calibrated, rubric-driven QA acceptance testing on Live2D character screenshots (multi-state bundle: neutral, wink/blink, mouth open, shy/blush, head turn, wireframe) or recorded MP4/WebM clips using the **Gemini Decisions API** (`model="gemini-decision-1"`, `POST /v1beta/decisions`).

## Included Assets

- Rubric bank (20 calibrated questions: 12 `noul` defect detectors, 3 `choice` classifiers, 5 `score` rubrics on 0–3 scale):
  [resources/rubric.json](./resources/rubric.json)
- Executable QA runner (supports multi-image labeled screenshots or uploaded video via Files API, invokes `POST /v1beta/decisions` with `gemini-decision-1`, outputs Markdown report + raw JSON + exit code `0` on PASS / `1` on FAIL or NEEDS_REVISION):
  [scripts/review_live2d.mjs](./scripts/review_live2d.mjs)

## Prerequisites

- `GEMINI_API_KEY` environment variable set (or present in workspace `.env.local`, or passed via `--api-key <KEY>`).
- Node.js 20+ (uses built-in `fetch` and `node:*` modules only; zero external dependencies).

## Workflow

1. **Capture multi-state Live2D evidence** (from a running local dev server or browser tab):
   Capture clean screenshots covering at least:
   - `neutral`: default bust-up pose
   - `wink`: eye closed / wink expression (checks eyelid clipping, lash curve, eye symmetry)
   - `surprised`: open mouth + raised brows (checks mouth cavity alignment, jaw warp)
   - `shy` or `tsundere`: head tilt/turn + gaze shift + blush (checks neck seam, back-hair gaps, parallax, cheek blush)
   - `full` or `mesh` (optional): full body / wireframe mesh check

2. **Run the reviewer script**:
   ```bash
   node .agents/skills/live2d-reviewer/scripts/review_live2d.mjs \
     --image "默认通常:/path/to/neutral.png" \
     --image "眨眼Wink:/path/to/wink.png" \
     --image "惊讶张嘴:/path/to/surprised.png" \
     --image "害羞歪头:/path/to/shy.png" \
     --resolution high \
     --out /path/to/live2d_qa_report.json
   ```
   - Supports `--video /path/to/clip.mp4` as well (automatically uploads via Gemini Files API and polls until `ACTIVE`).
   - Use `--resolution high` (default for images) to catch fine eyelash, lip-line, alpha halo, and neck-seam defects.
   - Pass `--rubric /path/to/custom_rubric.json` to override the default 20-item rubric.

3. **Interpret the calibrated verdict**:
   - **Defect checks (`type: "noul"`)**: Calibrated `P(yes)` in `[0.01, 0.99]` (lower is better).
     - `>= 0.50`: **FAIL** — defect confirmed; must fix before acceptance.
     - `0.25 – 0.49`: **WARN** — borderline issue; inspect closely and polish.
     - `< 0.25`: **PASS**.
   - **Classifiers (`type: "choice"`)**: Require `art_style_category` in `("genshin_anime_live2d", "classic_2d_cel")`, `facial_rig_quality == "clean_expressive"`, and `layer_integration == "seamless_live2d"`.
   - **Quality rubrics (`type: "score"`, 0–3 scale)**:
     - Zero `FAIL` defects + all classifiers healthy + `overall_live2d_readiness >= 2.2` and every score `>= 2.0` → **PASS (达到交付标准)**.
     - Otherwise → **NEEDS_REVISION / FAIL**; fix every flagged defect & warning, re-capture screenshots, and re-run until **PASS**.

4. **Iterate until PASS**:
   After fixing any flagged shader, mesh deformation, layer alpha, or UI issue, re-capture all affected states and re-run `review_live2d.mjs` to confirm calibrated probabilities drop below threshold and all scores meet target.
