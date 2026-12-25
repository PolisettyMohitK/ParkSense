# Camera & Slot Algorithm

How the platform turns a photo or camera frame into parking occupancy, and how
parking slots are decided. The vision service owns no state — it only reports
occupancy events to the Java backend, which remains the source of truth.

## 1. Where it fits

```mermaid
flowchart LR
    C[Camera / photo] --> V[Vision service]
    V -->|1. propose slots| R[Staff verify in UI]
    V -->|2. classify occupancy| E[POST /api/occupancy/events]
    E --> B[Java backend]
    B -->|WebSocket| D[Dashboards]
```

## 2. How parking slots are decided

There are two kinds of parking area, and each gets a different strategy.

### Structured parking (painted bays)
Slots are configured directly by staff: a code (`A01`), a position, and an
optional polygon. No detection required.

### Unstructured parking (open lots, yards, roadsides)
Two algorithms, exposed via `POST /slots/propose`:

**a. Line detection (`mode=lines`)** — for lots with visible markings:
1. Convert to grayscale, blur, run Canny edge detection.
2. Run a probabilistic Hough transform to get line segments.
3. Classify segments as horizontal (rail lines) or vertical (dividers).
4. Merge collinear segments into single spans.
5. Cut a bay between every pair of adjacent dividers, bounded top and bottom by
   the rail line and the divider lengths.
6. Discard bays narrower than 2% or wider than 30% of the image width.

**b. Grid proposal (`mode=grid`)** — when there are no markings, or as fallback:
divide the region of interest into `rows × cols` candidate bays.

`mode=auto` (the default) tries line detection first and falls back to the grid,
reporting which method it used and why.

Either way, proposals become **PROPOSED** spaces in the backend and are shown to
staff, who **verify** or **reject** them. A proposed space can be saved without a
code; a code is required before it can be verified. This keeps a human in the
loop, which the abstract requires for irregular areas.

Every slot is returned both in pixel coordinates and normalized (0..1) so the
frontend can overlay it on the image at any resolution. An annotated PNG overlay
is returned for review.

## 3. How occupancy is detected

The same method runs in two places with the same numbers: in the browser
(`frontend/src/vision/detect.ts`, used by Camera check and the home page) and in the
vision service (`POST /occupancy/detect`). A shared test picture
(`frontend/src/vision/fixtures/`) keeps the two in step.

### a. Ground mode (one picture, no reference)

1. **Straighten.** Each bay is given by its four corners. A perspective transform turns
   it into the same upright 16 × 32 patch, whatever the camera angle. Every cell averages
   many pixels, which removes the grain of the asphalt.
2. **Find the bare ground.** The strips just past the ends of the bays are open asphalt.
   The commonest brightness and colour there is this picture's ground level. Brightness
   is on a log scale, so shade is the same step down everywhere.
3. **Measure against it.** Nine numbers per bay: edges, contrast, colour, and how much of
   the bay still looks like bare ground, in full light or in shade.
4. **Decide.** A logistic model with fixed weights turns them into the chance that
   something is parked there. Above 0.5 is occupied. Confidence is the distance from 0.5.

There is no network to download and nothing to train on site. One picture takes about
10 ms in a browser on a desktop computer.

### b. Difference mode (with a photo of the empty lot)

```
score = min(1, mean(|gray_slot - gray_reference_slot|) / 40)
```

Useful for a camera that never moves. It is chosen when a reference picture is sent.

### How well it does

Scored on 24 rendered pictures (336 bays) that were never used for tuning: other camera
heights and angles, sun from other sides, cloud, evening lamps, long shadows, painted
lines, trees.

| Method | Bays right |
|---|---|
| Edges and texture, split at the largest gap (the first version) | 261 of 336 (77.7%) |
| Measured against the ground (now) | 334 of 336 (99.4%) |

**All of these pictures are computer-made.** Expect lower numbers on real cameras until
the weights have been checked on real photos. The bays it got wrong while tuning were
ones with a tree hanging over them.

## 4. Reporting to the backend

`POST /pipeline/run` (or `scripts/demo_pipeline.py`) maps each classified slot to
a backend space id and sends:

```json
{ "spaceId": 6, "state": "OCCUPIED", "source": "CAMERA",
  "confidence": 0.93, "externalId": "CAM-L1:frame-0001:6" }
```

`externalId` makes ingestion **idempotent**: the same frame re-sent returns the
original event id instead of creating a duplicate. The backend then derives the
space state, opens or closes a `ParkingSession`, links an active reservation, and
broadcasts the change over WebSocket.

The bridge keeps an in-memory last-known-state cache so unchanged slots are not
re-sent while the process is running.

## 5. Using it in the app

**Camera check** (`/camera`, ADMIN and MANAGER) needs no vision service. The picture is
read in the browser and never leaves the device.

1. Take a picture, choose one, or start with a sample.
2. Mark each row of bays once by its four corners and say how many bays it has.
3. Every bay is read at once. The same rows appear beside it as a 3D lot.
4. **Update live map** sends the changes as `CAMERA` events with idempotency keys. Bays
   that do not exist yet can be added as PROPOSED.

## 6. Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness + configured backend |
| POST | `/slots/propose` | Propose slots (mode=auto\|lines\|grid, roi, rows, cols) |
| POST | `/occupancy/detect` | Classify supplied slots (optional reference image, threshold) |
| POST | `/pipeline/run` | Detect and optionally push events (`push=true`) |
| POST | `/bridge/reset` | Clear the last-known-state cache |

Interactive docs: `http://localhost:8001/docs`.

## 7. Running it

```bash
cd vision-service
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --port 8001

# end-to-end demo against the running backend
.venv/bin/python scripts/demo_pipeline.py --occupied A06,A08 --push
```

Environment: `PARKING_API_URL`, `PARKING_USER`, `PARKING_PASSWORD`,
`CAMERA_CODE` (see `app/config.py`).

## 8. Limits and next steps

- **Tested on rendered pictures only** (see section 3). A set of real photos comes next.
- **It says "something is parked here", not what.** A skip or a stack of crates in a bay
  reads as occupied.
- **Rows are marked by hand once per camera.** Finding them automatically is only done
  for painted lines (`/slots/propose`).
- **No capture loop.** Pictures come from the caller; an RTSP poller would make it an
  always-on service.
- **One picture at a time.** Agreeing over two or three frames would stop a bay from
  flickering when someone walks through it.
