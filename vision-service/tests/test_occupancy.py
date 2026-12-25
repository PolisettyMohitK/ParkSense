import gzip
import json
from pathlib import Path

import cv2
import numpy as np
import pytest

from app.detection.occupancy import classify
from tests.synthetic import bay_polygons, synthetic_lot


def _slots():
    return [
        {"id": f"R1C{index + 1}", "polygon": polygon, "space_id": index + 1}
        for index, polygon in enumerate(bay_polygons())
    ]


def test_classifies_occupied_and_vacant_without_reference():
    image = synthetic_lot(occupied_bays=(1, 3))
    detections, threshold = classify(image, _slots())

    by_id = {detection.slot_id: detection for detection in detections}
    assert by_id["R1C2"].occupied is True
    assert by_id["R1C4"].occupied is True
    assert by_id["R1C1"].occupied is False
    assert by_id["R1C3"].occupied is False
    assert 0.0 < threshold < 1.0


def test_reference_image_mode_detects_change():
    empty = synthetic_lot(occupied_bays=())
    current = synthetic_lot(occupied_bays=(2,))
    detections, _ = classify(current, _slots(), reference=empty)

    by_id = {detection.slot_id: detection for detection in detections}
    assert by_id["R1C3"].occupied is True
    assert by_id["R1C1"].occupied is False
    assert by_id["R1C3"].method == "difference"


def test_confidence_is_bounded():
    image = synthetic_lot(occupied_bays=(0, 5))
    detections, _ = classify(image, _slots())
    for detection in detections:
        assert 0.0 <= detection.confidence <= 1.0
        assert 0.0 <= detection.score <= 1.0


# One picture shared with the web app's own test (frontend/src/vision/detect.test.ts).
FIXTURES = Path(__file__).parents[2] / "frontend" / "src" / "vision" / "fixtures"


def _shared_lot():
    lot = json.loads((FIXTURES / "lot.json").read_text())
    pixels = np.frombuffer(gzip.decompress((FIXTURES / "lot-320x180.rgb.gz").read_bytes()), np.uint8)
    image = cv2.cvtColor(pixels.reshape(lot["height"], lot["width"], 3), cv2.COLOR_RGB2BGR)
    slots = [{"id": bay["code"], "polygon": bay["corners"], "space_id": i} for i, bay in enumerate(lot["bays"])]
    return image, slots, lot["bays"]


def test_reads_a_slanted_camera_with_shadows_and_grain():
    image, slots, bays = _shared_lot()
    detections, threshold = classify(image, slots)
    assert threshold == 0.5
    assert [detection.occupied for detection in detections] == [bay["taken"] for bay in bays]


def test_scores_match_the_web_app():
    image, slots, bays = _shared_lot()
    detections, _ = classify(image, slots)
    assert [detection.score for detection in detections] == pytest.approx([bay["score"] for bay in bays], abs=1e-3)


def test_slot_outside_the_picture_is_never_reported_as_taken():
    image, _, _ = _shared_lot()
    detections, _ = classify(image, [{"id": "X", "polygon": [[900, 900], [950, 900], [950, 990], [900, 990]], "space_id": 1}])
    assert detections[0].occupied is False
