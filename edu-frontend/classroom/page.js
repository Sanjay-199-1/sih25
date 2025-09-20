export default function ClassroomPage() {
  return <h1>Classroom Page</h1>;
}
'use client'
import { useEffect, useRef } from "react";
import io from "socket.io-client";

const socket = io("http://localhost:5000");

export default function ClassroomPage() {
  const audioRef = useRef();

  useEffect(() => {
    async function startAudio() {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000 }
      });

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
      });

      stream.getTracks().forEach(track => pc.addTrack(track, stream));

      pc.ontrack = (event) => {
        const audio = audioRef.current;
        audio.srcObject = event.streams[0];
        audio.play();
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) socket.emit("signal", { candidate: event.candidate });
      };

      socket.on("signal", async (data) => {
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === "offer") {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit("signal", { sdp: answer });
          }
        } else if (data.candidate) {
          await pc.addIceCandidate(data.candidate);
        }
      });

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("signal", { sdp: offer });
    }

    startAudio();
  }, []);

  return (
    <div>
      <h1>Classroom Audio Streaming</h1>
      <audio ref={audioRef} autoPlay />
    </div>
  );
}
