const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const fs = require("fs");
const ffmpeg = require("fluent-ffmpeg");

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-room", (roomId, userId) => {
    socket.join(roomId);
    socket.to(roomId).emit("user-connected", userId);

    socket.on("signal", (data) => {
      socket.to(roomId).emit("signal", data);
    });

    socket.on("disconnect", () => {
      socket.to(roomId).emit("user-disconnected", userId);
    });
  });
});

// Endpoint to receive raw audio and compress it
app.post("/upload-audio", (req, res) => {
  const { filename, base64 } = req.body;
  const buffer = Buffer.from(base64, "base64");
  const inputPath = `server/recordings/${filename}.wav`;
  const outputPath = `server/recordings/${filename}.opus`;

  fs.writeFileSync(inputPath, buffer);

  // Compress with Opus codec at 48 kbps
  ffmpeg(inputPath)
    .audioCodec("libopus")
    .audioBitrate("48k")
    .toFormat("opus")
    .save(outputPath)
    .on("end", () => {
      fs.unlinkSync(inputPath); // remove original WAV
      res.json({ success: true, file: outputPath });
    })
    .on("error", (err) => res.status(500).json({ success: false, error: err.message }));
});

server.listen(5000, () => console.log("Server running on port 5000"));
