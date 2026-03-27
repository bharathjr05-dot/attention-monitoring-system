# ============================================================
#  STUDENT MONITORING SYSTEM — app.py  (AI Monitor API)
#  Works with mediapipe 0.10.x (new API — no mp.solutions)
#  Run: py -3.10 app.py
# ============================================================

from flask import Flask, request, jsonify
from flask_cors import CORS
import cv2
import numpy as np
import time

# ── MediaPipe new API (0.10.x) ────────────────────────────
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision
from mediapipe.tasks.python.vision import FaceLandmarker, FaceLandmarkerOptions

app = Flask(__name__)
CORS(app)

# ── Download model if not present ────────────────────────
import urllib.request
import os

MODEL_PATH = "face_landmarker.task"
MODEL_URL  = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"

if not os.path.exists(MODEL_PATH):
    print("Downloading MediaPipe face model (~6MB)...")
    urllib.request.urlretrieve(MODEL_URL, MODEL_PATH)
    print("Model downloaded.")

# ── Setup FaceLandmarker ──────────────────────────────────
options = FaceLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=MODEL_PATH),
    running_mode=mp_vision.RunningMode.IMAGE,
    num_faces=1,
    min_face_detection_confidence=0.5,
    min_face_presence_confidence=0.5,
    min_tracking_confidence=0.5,
    output_face_blendshapes=True,
)
landmarker = FaceLandmarker.create_from_options(options)

# ── Landmark indices ──────────────────────────────────────
LEFT_EYE  = [362, 385, 387, 263, 373, 380]
RIGHT_EYE = [33,  160, 158, 133, 153, 144]
MOUTH     = [61,  146,  91, 181,  84,  17, 314, 405, 321, 375, 291, 308]

# ── Thresholds ────────────────────────────────────────────
EAR_THRESHOLD   = 0.22
MAR_THRESHOLD   = 0.55
SLEEPY_SECONDS  = 2.5
DISTRACT_FRAMES = 8

# ── State ─────────────────────────────────────────────────
last_closed_time = None
distract_counter = 0

# ── Helpers ───────────────────────────────────────────────
def dist(p1, p2):
    return np.linalg.norm(np.array(p1) - np.array(p2))

def get_ear(lm, idx, w, h):
    pts = [(lm[i].x * w, lm[i].y * h) for i in idx]
    A = dist(pts[1], pts[5])
    B = dist(pts[2], pts[4])
    C = dist(pts[0], pts[3])
    return (A + B) / (2.0 * C)

def get_mar(lm, idx, w, h):
    pts = [(lm[i].x * w, lm[i].y * h) for i in idx]
    A = dist(pts[2],  pts[10])
    B = dist(pts[4],  pts[8])
    C = dist(pts[0],  pts[6])
    return (A + B) / (2.0 * C)

# ── Analyze endpoint ──────────────────────────────────────
@app.route('/analyze', methods=['POST'])
def analyze():
    global last_closed_time, distract_counter

    if 'frame' not in request.files:
        return jsonify({'error': 'No frame'}), 400

    data  = request.files['frame'].read()
    nparr = np.frombuffer(data, np.uint8)
    frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

    if frame is None:
        return jsonify({'error': 'Bad image'}), 400

    h, w = frame.shape[:2]

    # Convert to MediaPipe Image
    rgb   = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

    detection = landmarker.detect(mp_img)

    result = {
        'face_detected': False,
        'sleeping':      False,
        'yawning':       False,
        'not_looking':   False,
        'ear_value':     None,
        'mar_value':     None,
    }

    # No face
    if not detection.face_landmarks:
        distract_counter += 1
        if distract_counter > DISTRACT_FRAMES:
            result['not_looking'] = True
        return jsonify(result)

    result['face_detected'] = True
    distract_counter = 0
    lm = detection.face_landmarks[0]

    left_ear  = get_ear(lm, LEFT_EYE,  w, h)
    right_ear = get_ear(lm, RIGHT_EYE, w, h)
    avg_ear   = (left_ear + right_ear) / 2.0
    mouth_mar = get_mar(lm, MOUTH, w, h)

    result['ear_value'] = round(avg_ear, 3)
    result['mar_value'] = round(mouth_mar, 3)

    # Sleeping
    if avg_ear < EAR_THRESHOLD:
        if last_closed_time is None:
            last_closed_time = time.time()
        elif time.time() - last_closed_time > SLEEPY_SECONDS:
            result['sleeping'] = True
    else:
        last_closed_time = None

    # Yawning
    if mouth_mar > MAR_THRESHOLD:
        result['yawning'] = True

    # Distraction — head pose (nose offset from face center)
    nose      = lm[1]
    left_f    = lm[234]
    right_f   = lm[454]
    face_cx   = (left_f.x + right_f.x) / 2.0
    offset    = abs(nose.x - face_cx)

    if offset > 0.1:
        distract_counter += 1
    else:
        distract_counter = max(0, distract_counter - 1)

    if distract_counter > DISTRACT_FRAMES:
        result['not_looking'] = True

    return jsonify(result)

# ── Health ─────────────────────────────────────────────────
@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'engine': 'mediapipe-0.10.x'})

# ── Run ────────────────────────────────────────────────────
if __name__ == '__main__':
    print("\n✅  AI Monitor running at http://localhost:5000")
    print("    Engine: MediaPipe FaceLandmarker (0.10.x API)\n")
    app.run(host='0.0.0.0', port=5000, debug=False)
