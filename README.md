# EduWatch — Smart Classroom System
## Complete Setup & Run Guide

---

## FOLDER STRUCTURE

```
major_project/
│
├── server/
│   ├── server.js          ← Node.js backend (WebSocket + signaling)
│   ├── package.json
│   └── sessions/          ← auto-created, stores session reports
│
├── ai_monitor/
│   ├── app.py             ← Python Flask AI server
│   ├── sleeping_yawning.py        ← your existing file (copy here)
│   ├── distraction_eye.py         ← your existing file (copy here)
│   └── shape_predictor_68_face_landmarks.dat  ← download (link below)
│
└── public/
    ├── index.html         ← landing page
    ├── teacher.html       ← teacher dashboard
    ├── student.html       ← student meet page
    └── style.css
```

---

## STEP 1 — Install Node.js

Download and install from: https://nodejs.org (LTS version)

Verify:
```
node --version
npm --version
```

---

## STEP 2 — Install Python packages

Open terminal and run:
```
pip install flask flask-cors opencv-python dlib imutils scipy numpy
```

If dlib fails to install:
```
pip install cmake
pip install dlib
```

---

## STEP 3 — Download shape_predictor file

Download from:
https://github.com/davisking/dlib-models/raw/master/shape_predictor_68_face_landmarks.dat.bz2

Extract and place `shape_predictor_68_face_landmarks.dat` inside:
```
major_project/ai_monitor/
```

---

## STEP 4 — Install Node.js packages

```
cd major_project/server
npm install
```

---

## STEP 5 — Setup EmailJS (for post-class email report)

1. Go to https://www.emailjs.com and create a free account
2. Add an Email Service (Gmail recommended)
3. Create an Email Template with these variables:
   - {{to_email}}
   - {{room_id}}
   - {{duration}}
   - {{student_count}}
   - {{total_alerts}}
   - {{student_summary}}
   - {{alert_details}}
4. Copy your:
   - Public Key (from Account → API Keys)
   - Service ID
   - Template ID
5. Add this script tag in teacher.html BEFORE the closing </body>:
   ```html
   <script src="https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js"></script>
   <script>emailjs.init('YOUR_PUBLIC_KEY');</script>
   ```
6. In teacher.html, replace:
   - 'YOUR_SERVICE_ID'  → your EmailJS service ID
   - 'YOUR_TEMPLATE_ID' → your EmailJS template ID

---

## STEP 6 — RUN THE PROJECT

You need to open 2 terminals:

### Terminal 1 — Node.js Server:
```
cd major_project/server
node server.js
```
You should see: ✅ Server running at http://localhost:3000

### Terminal 2 — Python AI Server:
```
cd major_project/ai_monitor
python app.py
```
You should see: ✅ AI Monitor running at http://localhost:5000

---

## STEP 7 — USE THE APP

1. Open browser → http://localhost:3000
2. Teacher clicks "Create Class" → enters name → gets Room ID (e.g. A3B7XQ)
3. Teacher shares Room ID with students
4. Students open http://localhost:3000 → "Join Class" → enter Room ID, Roll No, Name
5. Teacher admits each student from the Requests tab
6. Class begins!

---

## HOW ATTENTION MONITORING WORKS

```
Student's Webcam
      ↓
student.html captures frame every 3 seconds
      ↓
Sends to http://localhost:5000/analyze  (Python Flask)
      ↓
Python runs:  EAR (eye aspect ratio) → sleeping/distracted
              MAR (mouth aspect ratio) → yawning
      ↓
Returns JSON: { sleeping: true/false, yawning: true/false, not_looking: true/false }
      ↓
student.html emits socket event → alert:attention
      ↓
server.js forwards to teacher
      ↓
Teacher dashboard shows: "22BCM509 (Bharath) is SLEEPING!"
```

---

## TEACHER DASHBOARD FEATURES

| Feature | How |
|---------|-----|
| Mic On/Off | Click "Mic" button in controls bar |
| Camera On/Off | Click "Camera" button in controls bar |
| Screen Share | Click "Share Screen" (all students see it) |
| Admit student | Requests tab → click Admit |
| Deny student | Requests tab → click Deny |
| Mute a student | Click 🎙 icon on student's tile |
| Disable student cam | Click 📷 icon on student's tile |
| Mute ALL students | Click "Mute All Students" |
| View attention scores | Dashboard tab |
| See all alerts | Alerts tab |
| Class chat | Chat tab |
| End class + report | Click "End Class" |
| Send email report | In report dialog → enter email → Send |

---

## STUDENT FEATURES

| Feature | How |
|---------|-----|
| Join with roll no & name | Landing page → Join Class |
| Wait for admission | Shown automatically |
| See teacher's video | Main area |
| See teacher's screen | Replaces main area when shared |
| My video preview | Bottom-right corner |
| Chat | Chat tab in sidebar |
| Leave class | "Leave Class" button |

---

## TROUBLESHOOTING

**Camera not working:**
- Make sure browser has camera permission
- Try Chrome or Edge (not Firefox for screen share)

**AI server not connecting:**
- Make sure python app.py is running on port 5000
- The AI badge in student page will say "AI Server Offline" if not running
- The app still works without AI monitoring

**Students can't connect to each other (WebRTC):**
- Both teacher and student must be on same network OR use ngrok
- For internet access: `ngrok http 3000` → share the ngrok URL

**dlib install fails:**
- Windows: install Visual Studio Build Tools first
- Mac: `brew install cmake`
- Linux: `sudo apt-get install cmake`

**Port 3000 already in use:**
- Change PORT in server.js: `const PORT = 4000;`

---

## FOR SUBMISSION / DEMO

To run on different computers (teacher + students on same WiFi):
1. Find teacher's PC IP: run `ipconfig` (Windows) or `ifconfig` (Mac/Linux)
2. Students open: http://[teacher-ip]:3000
3. AI server runs only on each student's machine at localhost:5000

For internet demo, use ngrok:
```
npm install -g ngrok
ngrok http 3000
```
Share the ngrok URL with students.
