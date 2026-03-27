// ============================================================
//  STUDENT MONITORING SYSTEM — server.js
//  Node.js + Express + Socket.IO
//  Handles: rooms, signaling, join requests, alerts, session
// ============================================================

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const fs = require("fs");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

// ─── In-memory session store ───────────────────────────────
// rooms = {
//   roomId: {
//     teacher: { socketId, name },
//     students: { socketId: { rollNo, name, socketId, micEnabled, camEnabled } },
//     pendingRequests: { socketId: { rollNo, name } },
//     alerts: [ { rollNo, name, type, time } ],
//     startTime: Date,
//   }
// }
const rooms = {};

// ─── Helpers ───────────────────────────────────────────────
function generateRoomId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function getRoom(roomId) {
  return rooms[roomId] || null;
}

function saveSession(roomId) {
  const room = getRoom(roomId);
  if (!room) return;
  const sessionPath = path.join(__dirname, `../sessions/${roomId}.json`);
  fs.mkdirSync(path.join(__dirname, "../sessions"), { recursive: true });
  fs.writeFileSync(sessionPath, JSON.stringify({ roomId, ...room, savedAt: new Date() }, null, 2));
}

// ─── REST: Create room (teacher) ───────────────────────────
app.post("/api/create-room", (req, res) => {
  const roomId = generateRoomId();
  rooms[roomId] = {
    teacher: null,
    students: {},
    pendingRequests: {},
    alerts: [],
    startTime: new Date(),
  };
  console.log(`[ROOM] Created: ${roomId}`);
  res.json({ roomId });
});

// ─── REST: Check room exists ───────────────────────────────
app.get("/api/room/:roomId", (req, res) => {
  const room = getRoom(req.params.roomId);
  if (!room) return res.status(404).json({ error: "Room not found" });
  res.json({ exists: true, studentCount: Object.keys(room.students).length });
});

// ─── REST: Get session report data ────────────────────────
app.get("/api/session/:roomId", (req, res) => {
  const room = getRoom(req.params.roomId);
  if (!room) return res.status(404).json({ error: "Session not found" });

  const report = {
    roomId: req.params.roomId,
    startTime: room.startTime,
    endTime: new Date(),
    duration: Math.round((new Date() - new Date(room.startTime)) / 60000),
    students: Object.values(room.students).map((s) => ({
      rollNo: s.rollNo,
      name: s.name,
      alerts: room.alerts.filter((a) => a.rollNo === s.rollNo),
      alertCount: room.alerts.filter((a) => a.rollNo === s.rollNo).length,
    })),
    totalAlerts: room.alerts.length,
    allAlerts: room.alerts,
  };
  res.json(report);
});

// ─── Socket.IO ─────────────────────────────────────────────
io.on("connection", (socket) => {
  console.log(`[SOCKET] Connected: ${socket.id}`);

  // ── Teacher joins as host ─────────────────────────────────
  socket.on("teacher:join", ({ roomId, name }) => {
    const room = getRoom(roomId);
    if (!room) return socket.emit("error", { message: "Room not found" });

    room.teacher = { socketId: socket.id, name: name || "Teacher" };
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.role = "teacher";

    console.log(`[TEACHER] ${name} joined room ${roomId}`);
    socket.emit("teacher:joined", {
      roomId,
      message: "You are now the host",
    });
  });

  // ── Student requests to join ──────────────────────────────
  socket.on("student:request-join", ({ roomId, rollNo, name }) => {
    const room = getRoom(roomId);
    if (!room) return socket.emit("error", { message: "Room not found" });
    if (!room.teacher) return socket.emit("error", { message: "Teacher not in room yet" });

    // Check duplicate roll number
    const duplicate = Object.values(room.students).find((s) => s.rollNo === rollNo);
    if (duplicate) return socket.emit("error", { message: "Roll number already in class" });

    room.pendingRequests[socket.id] = { rollNo, name, socketId: socket.id };
    socket.data.roomId = roomId;
    socket.data.role = "student";
    socket.data.rollNo = rollNo;
    socket.data.name = name;

    console.log(`[REQUEST] ${rollNo} - ${name} wants to join ${roomId}`);

    // Notify teacher
    io.to(room.teacher.socketId).emit("student:join-request", {
      socketId: socket.id,
      rollNo,
      name,
    });

    socket.emit("student:waiting", { message: "Waiting for teacher to admit you..." });
  });

  // ── Teacher admits student ────────────────────────────────
  socket.on("teacher:admit-student", ({ roomId, studentSocketId }) => {
    const room = getRoom(roomId);
    if (!room) return;

    const pending = room.pendingRequests[studentSocketId];
    if (!pending) return;

    // Move from pending to students
    room.students[studentSocketId] = {
      ...pending,
      micEnabled: true,
      camEnabled: true,
      joinedAt: new Date(),
    };
    delete room.pendingRequests[studentSocketId];

    const studentSocket = io.sockets.sockets.get(studentSocketId);
    if (studentSocket) {
      studentSocket.join(roomId);
      studentSocket.emit("student:admitted", {
        roomId,
        message: "You have been admitted to the class",
      });
    }

    // Notify teacher with updated student list
    io.to(room.teacher.socketId).emit("room:student-list", {
      students: Object.values(room.students),
    });

    // Notify ALL students in room about new peer (for WebRTC)
    socket.to(roomId).emit("student:new-peer", {
      socketId: studentSocketId,
      rollNo: pending.rollNo,
      name: pending.name,
    });

    console.log(`[ADMIT] ${pending.rollNo} - ${pending.name} admitted to ${roomId}`);
  });

  // ── Teacher denies student ────────────────────────────────
  socket.on("teacher:deny-student", ({ roomId, studentSocketId }) => {
    const room = getRoom(roomId);
    if (!room) return;

    delete room.pendingRequests[studentSocketId];

    const studentSocket = io.sockets.sockets.get(studentSocketId);
    if (studentSocket) {
      studentSocket.emit("student:denied", {
        message: "Teacher did not admit you to the class.",
      });
    }

    console.log(`[DENY] ${studentSocketId} denied from ${roomId}`);
  });

  // ─── WebRTC Signaling ─────────────────────────────────────

  // Student sends offer to teacher (or peer)
  socket.on("webrtc:offer", ({ targetSocketId, offer, fromSocketId }) => {
    io.to(targetSocketId).emit("webrtc:offer", {
      offer,
      fromSocketId: socket.id,
    });
  });

  // Target sends answer back
  socket.on("webrtc:answer", ({ targetSocketId, answer }) => {
    io.to(targetSocketId).emit("webrtc:answer", {
      answer,
      fromSocketId: socket.id,
    });
  });

  // ICE candidates
  socket.on("webrtc:ice-candidate", ({ targetSocketId, candidate }) => {
    io.to(targetSocketId).emit("webrtc:ice-candidate", {
      candidate,
      fromSocketId: socket.id,
    });
  });

  // ─── AI Attention Alerts ──────────────────────────────────
  // Student's browser sends alert (from Python Flask AI monitor result)
  socket.on("alert:attention", ({ roomId, rollNo, name, type }) => {
    const room = getRoom(roomId);
    if (!room) return;

    const alert = {
      rollNo,
      name,
      type, // "SLEEPING" | "YAWNING" | "NOT_LOOKING"
      time: new Date().toISOString(),
    };

    room.alerts.push(alert);

    console.log(`[ALERT] ${rollNo} - ${name}: ${type}`);

    // Send alert to teacher
    if (room.teacher) {
      io.to(room.teacher.socketId).emit("alert:received", alert);
    }
  });

  // ─── Teacher controls student mic/cam ─────────────────────
  socket.on("teacher:control-student", ({ roomId, studentSocketId, action }) => {
    // action: "mute" | "unmute" | "disable-cam" | "enable-cam"
    const room = getRoom(roomId);
    if (!room) return;

    const student = room.students[studentSocketId];
    if (!student) return;

    if (action === "mute") student.micEnabled = false;
    if (action === "unmute") student.micEnabled = true;
    if (action === "disable-cam") student.camEnabled = false;
    if (action === "enable-cam") student.camEnabled = true;

    // Tell the student's browser to mute/disable
    io.to(studentSocketId).emit("control:media", { action });

    // Update teacher's student list
    io.to(room.teacher.socketId).emit("room:student-list", {
      students: Object.values(room.students),
    });

    console.log(`[CONTROL] ${student.rollNo} → ${action}`);
  });

  // ─── Teacher screen sharing ───────────────────────────────
  socket.on("teacher:screen-share-started", ({ roomId }) => {
    socket.to(roomId).emit("teacher:screen-share-started", {
      socketId: socket.id,
    });
    console.log(`[SCREEN] Teacher started screen share in ${roomId}`);
  });

  socket.on("teacher:screen-share-stopped", ({ roomId }) => {
    socket.to(roomId).emit("teacher:screen-share-stopped");
    console.log(`[SCREEN] Teacher stopped screen share in ${roomId}`);
  });

  // ─── Teacher mic/video toggle (broadcast to students) ─────
  socket.on("teacher:toggle-mic", ({ roomId, enabled }) => {
    socket.to(roomId).emit("teacher:mic-status", { enabled });
  });

  socket.on("teacher:toggle-video", ({ roomId, enabled }) => {
    socket.to(roomId).emit("teacher:video-status", { enabled });
  });

  // ─── Chat message ─────────────────────────────────────────
  socket.on("chat:message", ({ roomId, sender, message, role }) => {
    io.to(roomId).emit("chat:message", {
      sender,
      message,
      role,
      time: new Date().toLocaleTimeString(),
    });
  });

  // ─── Disconnect ───────────────────────────────────────────
  socket.on("disconnect", () => {
    const { roomId, role, rollNo, name } = socket.data;
    if (!roomId) return;

    const room = getRoom(roomId);
    if (!room) return;

    if (role === "teacher") {
      // Teacher left — notify all students
      saveSession(roomId);
      io.to(roomId).emit("room:teacher-left", {
        message: "Teacher has ended the class.",
      });
      delete rooms[roomId];
      console.log(`[ROOM] Closed: ${roomId} (teacher left)`);
    } else if (role === "student") {
      // Student left
      delete room.students[socket.id];
      delete room.pendingRequests[socket.id];

      if (room.teacher) {
        io.to(room.teacher.socketId).emit("student:left", {
          socketId: socket.id,
          rollNo,
          name,
        });
        io.to(room.teacher.socketId).emit("room:student-list", {
          students: Object.values(room.students),
        });
      }

      // Notify other students to remove this peer
      socket.to(roomId).emit("student:peer-left", { socketId: socket.id });

      console.log(`[LEFT] ${rollNo} - ${name} left ${roomId}`);
    }
  });
});

// ─── Start server ──────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n✅  Server running at http://localhost:${PORT}`);
  console.log(`    Press Ctrl+C to stop\n`);
});
