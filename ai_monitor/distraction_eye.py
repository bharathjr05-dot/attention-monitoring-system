# ============================================================
#  distraction_eye.py — MediaPipe 0.10.x version
#  For standalone webcam testing via final.py
# ============================================================

import cv2
import numpy as np
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision
from mediapipe.tasks.python.vision import FaceLandmarker, FaceLandmarkerOptions
import os
import urllib.request

MODEL_PATH = "face_landmarker.task"
MODEL_URL  = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"

if not os.path.exists(MODEL_PATH):
    print("Downloading MediaPipe face model...")
    urllib.request.urlretrieve(MODEL_URL, MODEL_PATH)

options = FaceLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=MODEL_PATH),
    running_mode=mp_vision.RunningMode.IMAGE,
    num_faces=1,
    min_face_detection_confidence=0.5,
)
landmarker = FaceLandmarker.create_from_options(options)

LEFT_EYE  = [362, 385, 387, 263, 373, 380]
RIGHT_EYE = [33,  160, 158, 133, 153, 144]

DISTRACT_FRAMES     = 10
not_looking_counter = 0

def dist(p1, p2):
    return np.linalg.norm(np.array(p1) - np.array(p2))

def get_ear(lm, idx, w, h):
    pts = [(lm[i].x * w, lm[i].y * h) for i in idx]
    A = dist(pts[1], pts[5])
    B = dist(pts[2], pts[4])
    C = dist(pts[0], pts[3])
    return (A + B) / (2.0 * C)

def process_distraction(frame, _gray=None):
    global not_looking_counter
    h, w = frame.shape[:2]
    rgb  = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
    detection = landmarker.detect(mp_img)

    if not detection.face_landmarks:
        not_looking_counter += 1
        cv2.putText(frame, "NOT LOOKING", (50, 50),
                    cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 0, 255), 2)
        return frame

    lm        = detection.face_landmarks[0]
    left_ear  = get_ear(lm, LEFT_EYE,  w, h)
    right_ear = get_ear(lm, RIGHT_EYE, w, h)
    avg_ear   = (left_ear + right_ear) / 2.0

    nose    = lm[1]
    left_f  = lm[234]
    right_f = lm[454]
    face_cx = (left_f.x + right_f.x) / 2.0
    offset  = abs(nose.x - face_cx)

    if avg_ear < 0.25 or offset > 0.1:
        not_looking_counter += 1
    else:
        not_looking_counter = 0

    if not_looking_counter > DISTRACT_FRAMES:
        cv2.putText(frame, "NOT LOOKING", (50, 50),
                    cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 0, 255), 2)
    else:
        cv2.putText(frame, "LOOKING", (50, 50),
                    cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)

    return frame
