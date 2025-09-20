// server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const multer = require('multer');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 4000;
const RECORDINGS_DIR = path.join(__dirname, 'recordings');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(RECORDINGS_DIR)) fs.mkdirSync(RECORDINGS_DIR);
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR);

// simple in-memory room registry (for MVP)
const rooms = {}; // rooms[roomId] = { teacherId: socketId, students: Set(...) }

// recording write streams per room
const recordStreams = {}; // recordStreams[roomId] = { tmpPath, stream }

io.on('connection', socket => {
  console.log('socket connected', socket.id);

  socket.on('join-room', ({ roomId, role }) => {
    socket.join(roomId);
    socket.roomId = roomId;
    socket.role = role;
    rooms[roomId] = rooms[roomId] || { students: new Set(), teacherId: null };
    if (role === 'teacher') {
      rooms[roomId].teacherId = socket.id;
      // announce to room that teacher is available
      io.to(roomId).emit('teacher-available', { teacherId: socket.id });
      console.log(`Teacher ${socket.id} joined room ${roomId}`);
    } else {
      rooms[roomId].students.add(socket.id);
      console.log(`Student ${socket.id} joined room ${roomId}`);
      // notify teacher (if present)
      if (rooms[roomId].teacherId) {
        io.to(rooms[roomId].teacherId).emit('student-joined', { studentId: socket.id });
        // also tell the new student who the teacher is
        io.to(socket.id).emit('teacher-available', { teacherId: rooms[roomId].teacherId });
      }
    }
  });

  // Signaling: forward offers/answers/candidates
  socket.on('offer', ({ to, sdp }) => {
    io.to(to).emit('offer', { from: socket.id, sdp });
  });
  socket.on('answer', ({ to, sdp }) => {
    io.to(to).emit('answer', { from: socket.id, sdp });
  });
  socket.on('ice-candidate', ({ to, candidate }) => {
    io.to(to).emit('ice-candidate', { from: socket.id, candidate });
  });

  // Recording control: teacher calls rec-start / rec-chunk / rec-stop
  socket.on('rec-start', ({ roomId }) => {
    const tmpPath = path.join(RECORDINGS_DIR, `${roomId}.webm`);
    const ws = fs.createWriteStream(tmpPath, { flags: 'w' });
    recordStreams[roomId] = { tmpPath, ws };
    console.log('rec-start', roomId, '->', tmpPath);
  });

  // This receives binary chunks from the browser; socket.io handles binary transfer.
  socket.on('rec-chunk', (roomId, chunk) => {
    if (!recordStreams[roomId]) return;
    const buf = Buffer.from(chunk);
    recordStreams[roomId].ws.write(buf);
  });

  socket.on('rec-stop', async ({ roomId }) => {
    if (!recordStreams[roomId]) return;
    recordStreams[roomId].ws.end();
    const inPath = recordStreams[roomId].tmpPath;
    const outName = `lecture-${roomId}-${Date.now()}.ogg`; // Opus inside OGG
    const outPath = path.join(RECORDINGS_DIR, outName);
    console.log('rec-stop -> ffmpeg', inPath, '->', outPath);
    // Transcode to low-bitrate opus (32kbps) for downloads
    const ff = spawn('ffmpeg', ['-y', '-i', inPath, '-c:a', 'libopus', '-b:a', '32k', outPath]);

    ff.stderr.on('data', d => console.log('ffmpeg:', d.toString()));
    ff.on('close', code => {
      console.log('ffmpeg finished', code);
      // remove tmp
      try { fs.unlinkSync(inPath); } catch (e) {}
      // optional: store metadata somewhere (DB). For MVP we just log.
      delete recordStreams[roomId];
      // Notify room / clients about new recording URL
      io.to(roomId).emit('recording-ready', { url: `/recordings/${outName}`, name: outName });
    });
  });

  socket.on('disconnect', () => {
    console.log('disconnect', socket.id);
    const roomId = socket.roomId;
    if (roomId && rooms[roomId]) {
      if (socket.role === 'teacher') {
        rooms[roomId].teacherId = null;
        io.to(roomId).emit('teacher-left');
      } else {
        rooms[roomId].students.delete(socket.id);
      }
    }
  });
});

// static endpoint to list recordings
app.get('/recordings', (req, res) => {
  const files = fs.readdirSync(RECORDINGS_DIR).filter(f => f.endsWith('.ogg') || f.endsWith('.mp3') || f.endsWith('.webm'));
  res.json(files);
});

// download a single recording
app.get('/recordings/:name', (req, res) => {
  const name = req.params.name;
  const p = path.join(RECORDINGS_DIR, name);
  if (!fs.existsSync(p)) return res.status(404).send('not found');
  res.sendFile(p);
});

// upload slides (simple)
const upload = multer({ dest: UPLOADS_DIR });
app.post('/upload-slide', upload.single('slide'), (req, res) => {
  // returns file info; in production, move to S3/MinIO and add DB entry
  res.json({ ok: true, file: req.file });
});

server.listen(PORT, () => {
  console.log('Server listening on', PORT);
});
