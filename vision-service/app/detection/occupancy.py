"""Occupancy classification for known parking slots.

Two scoring modes:

* ``difference`` - when a reference photo of the empty lot exists, a slot is
  occupied when the pixels inside it differ enough from the reference. This is
  the most reliable mode for a fixed camera.
* ``ground``     - without a reference, each slot is straightened into a small
  upright patch and measured against the bare ground of the same picture:
  edges, contrast, colour and how much bare ground is left. A small logistic
  model turns the nine measurements into a chance of being occupied.

The web app runs the ``ground`` mode in the browser with the same steps and the
same numbers (frontend/src/vision/detect.ts). Change both together.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import cv2
import numpy as np

from ..utils.geometry import Polygon

# One weight per measurement in ``measure_slot``, then the offset. See docs/architecture/camera-algorithm.md.
WEIGHTS = (7.396, 4.189, 1.086, 0.748, 6.118, 3.356, 3.348, 4.017, -0.817, -5.393)
ACROSS, ALONG, FINE = 16, 32, 4
DIFFERENCE_SCALE = 40.0


@dataclass
class ScoredSlot:
    slot_id: str
    space_id: int | None
    polygon: Polygon
    score: float
    method: str


@dataclass
class SlotDetection:
    slot_id: str
    space_id: int | None
    occupied: bool
    score: float
    confidence: float
    method: str


def _mask_for(polygon: Polygon, shape: tuple[int, int]) -> np.ndarray:
    mask = np.zeros(shape, dtype=np.uint8)
    points = np.array([[int(x), int(y)] for x, y in polygon], dtype=np.int32)
    cv2.fillPoly(mask, [points], 255)
    return mask


def _corners(polygon: Polygon) -> np.ndarray:
    """Four corners, starting top left and going round; other shapes use their bounding box."""
    points = np.array(polygon, dtype=np.float64)
    if len(points) != 4:
        (x1, y1), (x2, y2) = points.min(0), points.max(0)
        points = np.array([[x1, y1], [x2, y1], [x2, y2], [x1, y2]])
    return points


def _patch(image: np.ndarray, corners: np.ndarray, u: tuple, v: tuple, across: int, along: int):
    """Straighten part of a slot into ``along`` x ``across`` averaged cells: (tone, tint, share inside the picture)."""
    a, b, c, d = corners
    (x1, y1), (x2, y2), (sx, sy) = b - c, d - c, a - b + c - d
    det = x1 * y2 - x2 * y1
    g = (sx * y2 - x2 * sy) / det if det else 0.0
    h = (x1 * sy - sx * y1) / det if det else 0.0
    us = u[0] + (np.arange(across * FINE) + 0.5) / (across * FINE) * (u[1] - u[0])
    vs = v[0] + (np.arange(along * FINE) + 0.5) / (along * FINE) * (v[1] - v[0])
    uu, vv = np.meshgrid(us, vs)
    w = g * uu + h * vv + 1.0
    x = (a[0] + (b[0] - a[0] + g * b[0]) * uu + (d[0] - a[0] + h * d[0]) * vv) / w
    y = (a[1] + (b[1] - a[1] + g * b[1]) * uu + (d[1] - a[1] + h * d[1]) * vv) / w
    height, width = image.shape[:2]
    inside = float(((x >= 0) & (y >= 0) & (x < width) & (y < height)).mean())
    pixels = image[np.clip(y.astype(int), 0, height - 1), np.clip(x.astype(int), 0, width - 1)].astype(np.float64)
    cells = pixels.reshape(along, FINE, across, FINE, 3).mean((1, 3))
    light = cells @ (0.114, 0.587, 0.299)
    tint = np.stack([(cells[..., 2] - light) / (light + 10.0), (cells[..., 0] - light) / (light + 10.0)], -1)
    return np.log(light + 10.0), tint, inside


def find_ground(image: np.ndarray, slots: Sequence[np.ndarray]) -> tuple[float, np.ndarray] | None:
    """Commonest brightness and colour just outside the ends of the slots, and inside them."""
    tones, tints = [], []
    for corners in slots:
        for span in ((-0.42, -0.1), (1.1, 1.42), (0.1, 0.9)):
            tone, tint, inside = _patch(image, corners, (0.1, 0.9), span, 8, 6)
            if inside >= 0.98:
                tones.append(tone.ravel())
                tints.append(tint.reshape(-1, 2))
    if not tones:
        return None
    tone, tint = np.concatenate(tones), np.concatenate(tints)
    counts, bins = np.histogram(tone, bins=60, range=(2.3, 5.6))
    best = int(np.argmax(np.convolve(counts, (1, 2, 3, 2, 1), "same")))
    near = np.abs(tone - (bins[best] + bins[best + 1]) / 2) < 0.14
    if not near.any():
        return None
    return float(np.median(tone[near])), np.median(tint[near], 0)


def measure_slot(image: np.ndarray, corners: np.ndarray, ground: tuple[float, np.ndarray]) -> np.ndarray:
    """The nine measurements of one slot, in the order of ``WEIGHTS``."""
    tone, tint, _ = _patch(image, corners, (0.1, 0.9), (0.08, 0.92), ACROSS, ALONG)
    level = tone - ground[0]
    step = np.minimum(np.abs(level[1:, 1:] - level[1:, :-1]) + np.abs(level[1:, 1:] - level[:-1, 1:]), 1.0)
    colour = np.sqrt(((tint - ground[1]) ** 2).sum(-1))
    ordered = np.sort(level.ravel())
    cells = len(ordered)
    return np.array([
        step.mean(),
        (step > 0.22).mean(),
        ordered[int(cells * 0.9)] - ordered[int(cells * 0.1)],
        np.minimum(np.abs(level), 1.2).mean(),
        np.minimum(colour, 0.5).mean(),
        (level > 0.22).mean(),
        (level < -1.05).mean(),
        level.mean(1).std(),
        (np.abs(level) < 0.16).mean(),
    ])


def _ground_scores(image: np.ndarray, polygons: Sequence[Polygon]) -> list[float]:
    corners = [_corners(polygon) for polygon in polygons]
    ground = find_ground(image, corners)
    if ground is None:
        return [0.0] * len(corners)
    weights = np.array(WEIGHTS)
    return [float(1.0 / (1.0 + np.exp(-(measure_slot(image, item, ground) @ weights[:-1] + weights[-1])))) for item in corners]


def _difference_score(gray: np.ndarray, reference: np.ndarray, mask: np.ndarray) -> float:
    inside = mask > 0
    if not inside.any():
        return 0.0
    difference = cv2.absdiff(gray, reference)
    mean_difference = float(difference[inside].mean())
    return min(1.0, mean_difference / DIFFERENCE_SCALE)


def score_slots(
    image: np.ndarray,
    slots: Sequence[dict],
    reference: np.ndarray | None = None,
) -> list[ScoredSlot]:
    """Compute a raw occupancy score per slot. ``slots`` items need id/polygon/space_id."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    reference_gray = None
    if reference is not None:
        reference_gray = cv2.cvtColor(reference, cv2.COLOR_BGR2GRAY)
        if reference_gray.shape != gray.shape:
            reference_gray = cv2.resize(reference_gray, (gray.shape[1], gray.shape[0]))

    if reference_gray is not None:
        method = "difference"
        scores = [_difference_score(gray, reference_gray, _mask_for(slot["polygon"], gray.shape)) for slot in slots]
    else:
        method = "ground"
        scores = _ground_scores(image, [slot["polygon"] for slot in slots])

    scored: list[ScoredSlot] = []
    for slot, score in zip(slots, scores):
        scored.append(
            ScoredSlot(
                slot_id=str(slot.get("id") or slot.get("label") or ""),
                space_id=slot.get("space_id"),
                polygon=slot["polygon"],
                score=score,
                method=method,
            )
        )
    return scored


def auto_threshold(scores: Sequence[float], floor: float = 0.10, min_gap: float = 0.15) -> float:
    """Split scores at the largest gap between consecutive values.

    Used with a reference photo, where the size of a change depends on the
    light. Without a clear gap we fall back to a floor so noise is never
    reported as a parked car.
    """
    if len(scores) < 3:
        return floor
    ordered = sorted(float(score) for score in scores)
    best_gap = 0.0
    best_midpoint = ordered[0]
    for lower, upper in zip(ordered, ordered[1:]):
        gap = upper - lower
        if gap > best_gap:
            best_gap = gap
            best_midpoint = (lower + upper) / 2.0
    if best_gap >= min_gap:
        return max(floor, best_midpoint)
    return floor


def classify(
    image: np.ndarray,
    slots: Sequence[dict],
    reference: np.ndarray | None = None,
    threshold: float | None = None,
    prior: dict[str, bool] | None = None,
) -> tuple[list[SlotDetection], float]:
    """Classify every slot, returning detections and the threshold used."""
    scored = score_slots(image, slots, reference)
    if not scored:
        return [], threshold if threshold is not None else 0.5

    if threshold is None:
        # The ground model already gives a chance between 0 and 1, so its line is simply the middle.
        threshold = 0.5 if reference is None else auto_threshold([item.score for item in scored])
    threshold = max(0.05, min(0.95, threshold))

    detections: list[SlotDetection] = []
    for item in scored:
        occupied = item.score >= threshold
        confidence = min(1.0, abs(item.score - threshold) / max(threshold, 1.0 - threshold, 1e-6))
        if prior and item.slot_id in prior:
            if prior[item.slot_id] == occupied:
                confidence = min(1.0, confidence + 0.15)
            else:
                confidence = max(0.05, confidence - 0.10)
        detections.append(
            SlotDetection(
                slot_id=item.slot_id,
                space_id=item.space_id,
                occupied=occupied,
                score=round(item.score, 4),
                confidence=round(confidence, 4),
                method=item.method,
            )
        )
    return detections, threshold
